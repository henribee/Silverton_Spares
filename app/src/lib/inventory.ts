import { supabase } from './supabase'

export type LocationRow = {
  id: string
  code: string
  name: string | null
  location_type: string
  barcode_value: string
}

export type PartMatch = {
  part_id: string
  silverton_sku: string
  part_name: string
  match_type: string
  alias_number: string | null
  source_name: string | null
  verified: boolean
}

export type StockTotal = {
  part_id: string
  silverton_sku: string
  name: string
  on_hand: number
  reorder_point: number | null
  is_low: boolean
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export async function stockTotals(): Promise<StockTotal[]> {
  const { data, error } = await client()
    .from('part_stock_totals')
    .select('part_id, silverton_sku, name, on_hand, reorder_point, is_low')
    .order('name')
  if (error) throw error
  return (data ?? []) as StockTotal[]
}

export async function receivingLocations(): Promise<LocationRow[]> {
  const { data, error } = await client()
    .from('locations')
    .select('id, code, name, location_type, barcode_value')
    .eq('location_type', 'other')
    .order('code')
  if (error) throw error
  return (data ?? []) as LocationRow[]
}

export async function resolveLocation(code: string): Promise<LocationRow[]> {
  const { data, error } = await client().rpc('resolve_location_code', { p_code: code.trim() })
  if (error) throw error
  return (data ?? []) as LocationRow[]
}

export async function resolvePart(code: string): Promise<PartMatch[]> {
  const { data, error } = await client().rpc('resolve_part_code', { p_code: code.trim() })
  if (error) throw error
  return (data ?? []) as PartMatch[]
}

export async function qtyAt(partId: string, locationId: string): Promise<number> {
  const { data, error } = await client()
    .from('stock')
    .select('qty')
    .eq('part_id', partId)
    .eq('location_id', locationId)
    .maybeSingle()
  if (error) throw error
  return Number(data?.qty ?? 0)
}

export type CatalogOption = { id: string; code: string; name: string }
export type SourceOption = { id: string; name: string }
export type PartSummary = { id: string; silverton_sku: string; name: string }

const aliasTypes = ['manufacturer', 'supplier', 'oem', 'legacy', 'barcode', 'customer', 'other'] as const
export type AliasType = (typeof aliasTypes)[number]

export async function catalogChoices(): Promise<{
  categories: CatalogOption[]
  colors: CatalogOption[]
  sizes: CatalogOption[]
  sources: SourceOption[]
}> {
  const db = client()
  const [categories, colors, sizes, sources] = await Promise.all([
    db.from('categories').select('id, category_code, name').order('name'),
    db.from('colors').select('id, color_code, name').order('name'),
    db.from('sizes').select('id, size_code, name').order('name'),
    db.from('sources').select('id, name').order('name'),
  ])
  if (categories.error) throw categories.error
  if (colors.error) throw colors.error
  if (sizes.error) throw sizes.error
  if (sources.error) throw sources.error
  return {
    categories: (categories.data ?? []).map((row) => ({
      id: row.id,
      code: row.category_code,
      name: row.name,
    })),
    colors: (colors.data ?? []).map((row) => ({ id: row.id, code: row.color_code, name: row.name })),
    sizes: (sizes.data ?? []).map((row) => ({ id: row.id, code: row.size_code, name: row.name })),
    sources: (sources.data ?? []) as SourceOption[],
  }
}

export async function searchParts(query: string): Promise<PartSummary[]> {
  const safe = query.trim().replace(/[%_,.()]/g, ' ')
  if (safe.length < 2) return []
  const { data, error } = await client()
    .from('parts')
    .select('id, silverton_sku, name')
    .or(`name.ilike.%${safe}%,silverton_sku.ilike.%${safe}%`)
    .order('name')
    .limit(20)
  if (error) throw error
  return (data ?? []) as PartSummary[]
}

export async function createPartFromScan(input: {
  code: string
  name: string
  categoryId: string
  colorId: string
  sizeId: string | null
  uom: string
  sourceId: string | null
  aliasType: AliasType
}): Promise<PartMatch> {
  const db = client()
  const { data: created, error } = await db
    .from('parts')
    .insert({
      category_id: input.categoryId,
      color_id: input.colorId,
      size_id: input.sizeId,
      name: input.name.trim(),
      uom: input.uom.trim() || 'each',
    })
    .select('id, silverton_sku, name')
    .single()
  if (error) throw error

  const { error: aliasError } = await db.from('part_aliases').insert({
    part_id: created.id,
    alias_number: input.code.trim(),
    alias_type: input.aliasType,
    source_id: input.sourceId,
    verified: false,
  })
  if (aliasError) {
    throw new Error(
      `Created ${created.silverton_sku}, but the scanned number was not saved: ${aliasError.message}`,
    )
  }

  const sourceName = input.sourceId
    ? ((await db.from('sources').select('name').eq('id', input.sourceId).maybeSingle()).data?.name ?? null)
    : null

  return {
    part_id: created.id,
    silverton_sku: created.silverton_sku,
    part_name: created.name,
    match_type: 'alias',
    alias_number: input.code.trim(),
    source_name: sourceName,
    verified: false,
  }
}

export async function linkScannedAlias(input: {
  part: PartSummary
  code: string
  sourceId: string | null
  aliasType: AliasType
  sourceName: string | null
}): Promise<PartMatch> {
  const { error } = await client().from('part_aliases').insert({
    part_id: input.part.id,
    alias_number: input.code.trim(),
    alias_type: input.aliasType,
    source_id: input.sourceId,
    verified: false,
  })
  if (error) throw error
  return {
    part_id: input.part.id,
    silverton_sku: input.part.silverton_sku,
    part_name: input.part.name,
    match_type: 'alias',
    alias_number: input.code.trim(),
    source_name: input.sourceName,
    verified: false,
  }
}

export async function receive(partId: string, locationId: string, qty: number) {
  const { data, error } = await client().rpc('apply_movement', {
    p_part_id: partId,
    p_from: null,
    p_to: locationId,
    p_qty: qty,
    p_type: 'receive',
    p_idempotency_key: crypto.randomUUID(),
    p_note: null,
  })
  if (error) throw error
  return data
}
