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
