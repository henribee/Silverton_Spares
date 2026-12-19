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

export type BinLabel = {
  id: string
  binName: string
  zoneName: string
  warehouseName: string
  barcodeValue: string
}

type LocationNode = {
  id: string
  name: string | null
  location_type: string
  barcode_value: string
  parent_id: string | null
}

export async function binLabels(): Promise<BinLabel[]> {
  const { data, error } = await client()
    .from('locations')
    .select('id, name, location_type, barcode_value, parent_id')
    .eq('active', true)
  if (error) throw error
  const nodes = new Map((data as LocationNode[] | null ?? []).map((row) => [row.id, row]))
  const labels: BinLabel[] = []
  for (const row of nodes.values()) {
    if (row.location_type !== 'bin') continue
    const zone = row.parent_id ? nodes.get(row.parent_id) : undefined
    const warehouse = zone?.parent_id ? nodes.get(zone.parent_id) : undefined
    labels.push({
      id: row.id,
      binName: row.name?.trim() || row.barcode_value,
      zoneName: zone?.name?.trim() || zone?.barcode_value || '',
      warehouseName: warehouse?.name?.trim() || warehouse?.barcode_value || '',
      barcodeValue: row.barcode_value,
    })
  }
  labels.sort((a, b) => a.barcodeValue.localeCompare(b.barcodeValue))
  return labels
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

export type PartHit = {
  part_id: string
  silverton_sku: string
  name: string
  description: string | null
  on_hand: number | null
  alias_number: string | null
}

export async function findParts(query: string): Promise<PartHit[]> {
  const safe = query.trim().replace(/[%_,.()]/g, ' ')
  if (safe.length < 2) return []
  const db = client()
  const [named, aliased, exact] = await Promise.all([
    db
      .from('parts')
      .select('id, silverton_sku, name')
      .or(`name.ilike.%${safe}%,silverton_sku.ilike.%${safe}%`)
      .order('name')
      .limit(25),
    db
      .from('part_aliases')
      .select('alias_number, parts!inner(id, silverton_sku, name)')
      .ilike('alias_number', `%${safe}%`)
      .limit(25),
    resolvePart(query.trim()),
  ])
  if (named.error) throw named.error
  if (aliased.error) throw aliased.error

  const hits = new Map<string, PartHit>()
  const add = (hit: PartHit) => {
    const existing = hits.get(hit.part_id)
    if (!existing) hits.set(hit.part_id, hit)
    else if (!existing.alias_number && hit.alias_number) existing.alias_number = hit.alias_number
  }
  for (const row of named.data ?? []) {
    add({
      part_id: row.id,
      silverton_sku: row.silverton_sku,
      name: row.name,
      description: null,
      on_hand: null,
      alias_number: null,
    })
  }
  for (const row of aliased.data ?? []) {
    const linked = row.parts as unknown as
      | { id: string; silverton_sku: string; name: string }
      | { id: string; silverton_sku: string; name: string }[]
    const part = Array.isArray(linked) ? linked[0] : linked
    if (!part) continue
    add({
      part_id: part.id,
      silverton_sku: part.silverton_sku,
      name: part.name,
      description: null,
      on_hand: null,
      alias_number: row.alias_number,
    })
  }
  for (const row of exact) {
    add({
      part_id: row.part_id,
      silverton_sku: row.silverton_sku,
      name: row.part_name,
      description: null,
      on_hand: null,
      alias_number: row.alias_number,
    })
  }

  const ids = [...hits.keys()]
  if (ids.length > 0) {
    const [totals, details] = await Promise.all([
      db.from('part_stock_totals').select('part_id, on_hand').in('part_id', ids),
      db.from('parts').select('id, description').in('id', ids),
    ])
    if (totals.error) throw totals.error
    if (details.error) throw details.error
    for (const row of totals.data ?? []) {
      const hit = hits.get(row.part_id)
      if (hit) hit.on_hand = Number(row.on_hand)
    }
    for (const row of details.data ?? []) {
      const hit = hits.get(row.id)
      if (hit) hit.description = row.description?.trim() || null
    }
  }
  return [...hits.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export type PartImportRow = {
  line: number
  importKey: string
  assemblyLetter: string
  picture: string
  categoryCode: string
  colorCode: string
  sizeCode: string
  name: string
  description: string
  uom: string
  reorderPoint: string
  reorderQty: string
  status: string
  notes: string
}

export type PartImportResult = {
  line: number
  importKey: string
  name: string
  silvertonSku: string | null
  error: string | null
}

export async function importPartRows(rows: PartImportRow[], sourceId: string | null): Promise<PartImportResult[]> {
  const lists = await catalogChoices()
  const categoryByCode = new Map(lists.categories.map((row) => [row.code.toUpperCase(), row.id]))
  const colorByCode = new Map(lists.colors.map((row) => [row.code.toUpperCase(), row.id]))
  const sizeByCode = new Map(lists.sizes.map((row) => [row.code.toUpperCase(), row.id]))
  const results: PartImportResult[] = []

  for (const row of rows) {
    const categoryId = categoryByCode.get(row.categoryCode.toUpperCase())
    const colorId = colorByCode.get(row.colorCode.toUpperCase())
    const sizeId = row.sizeCode ? sizeByCode.get(row.sizeCode.toUpperCase()) : null
    const status = row.status.trim().toLowerCase() || 'active'
    const point = numberOrBlank(row.reorderPoint)
    const qty = numberOrBlank(row.reorderQty)
    if (!row.importKey.trim()) {
      results.push(fail(row, 'Manufacturer part number is required'))
      continue
    }
    if (!row.name.trim()) {
      results.push(fail(row, 'Name is required'))
      continue
    }
    if (!categoryId) {
      results.push(fail(row, `Unknown category ${row.categoryCode || '(blank)'}`))
      continue
    }
    if (!colorId) {
      results.push(fail(row, `Unknown color ${row.colorCode || '(blank)'}`))
      continue
    }
    if (row.sizeCode && !sizeId) {
      results.push(fail(row, `Unknown size ${row.sizeCode}`))
      continue
    }
    if (status !== 'active' && status !== 'obsolete' && status !== 'superseded') {
      results.push(fail(row, `Status must be active, obsolete, or superseded`))
      continue
    }
    if (point === 'bad' || qty === 'bad') {
      results.push(fail(row, 'Reorder point and reorder quantity must be numbers'))
      continue
    }
    if (row.importKey && !sourceId) {
      results.push(fail(row, 'Choose a source so the manufacturer number can be saved'))
      continue
    }
    const letter = row.assemblyLetter.trim().toUpperCase()
    if (letter && !/^[A-Z0-9]{1,2}$/.test(letter)) {
      results.push(fail(row, 'Assembly letter must be 1 or 2 letters or digits'))
      continue
    }
    const attributes: Record<string, string> = {}
    if (letter) attributes.assembly_letter = letter
    if (row.picture.trim()) attributes.picture = row.picture.trim()

    const { data: created, error } = await client()
      .from('parts')
      .insert({
        category_id: categoryId,
        color_id: colorId,
        size_id: sizeId,
        name: row.name.trim(),
        description: row.description.trim() || null,
        uom: row.uom.trim() || 'each',
        status,
        reorder_point: point,
        reorder_qty: qty,
        notes: row.notes.trim() || null,
        ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
      })
      .select('id, silverton_sku')
      .single()
    if (error) {
      results.push(fail(row, error.message))
      continue
    }
    if (row.importKey) {
      const { error: aliasError } = await client().from('part_aliases').insert({
        part_id: created.id,
        alias_number: row.importKey.trim(),
        alias_type: 'manufacturer',
        source_id: sourceId,
        verified: false,
      })
      if (aliasError) {
        results.push({
          line: row.line,
          importKey: row.importKey,
          name: row.name,
          silvertonSku: created.silverton_sku,
          error: `Part ${created.silverton_sku} was created, but the manufacturer number was not saved: ${aliasError.message}`,
        })
        continue
      }
    }
    results.push({
      line: row.line,
      importKey: row.importKey,
      name: row.name,
      silvertonSku: created.silverton_sku,
      error: null,
    })
  }
  return results
}

function fail(row: PartImportRow, error: string): PartImportResult {
  return { line: row.line, importKey: row.importKey, name: row.name, silvertonSku: null, error }
}

function numberOrBlank(value: string): number | null | 'bad' {
  const text = value.trim()
  if (!text) return null
  const number = Number(text)
  return Number.isFinite(number) ? number : 'bad'
}

export async function movePart(partId: string, fromId: string, toId: string, qty: number) {
  const { data, error } = await client().rpc('apply_movement', {
    p_part_id: partId,
    p_from: fromId,
    p_to: toId,
    p_qty: qty,
    p_type: 'move',
    p_idempotency_key: crypto.randomUUID(),
    p_note: null,
  })
  if (error) throw error
  return data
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
