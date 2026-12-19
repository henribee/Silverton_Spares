import type { PartImportRow } from './inventory'

const required = ['category_code', 'color_code', 'name']

export function parsePartsCsv(text: string): { rows: PartImportRow[]; error: string | null } {
  const table = parseCsv(text.replace(/^\uFEFF/, ''))
  const header = table[0]?.map((cell) => cell.trim().toLowerCase()) ?? []
  if (header.length === 0 || header.every((cell) => cell === '')) {
    return { rows: [], error: 'The file is empty' }
  }
  const missing = required.filter((name) => !header.includes(name))
  if (!header.includes('manufacturer_part_number') && !header.includes('import_key')) {
    missing.push('manufacturer_part_number')
  }
  if (missing.length > 0) {
    return { rows: [], error: `Missing columns: ${missing.join(', ')}` }
  }
  const index = (name: string) => header.indexOf(name)
  const rows: PartImportRow[] = []
  for (let i = 1; i < table.length; i++) {
    const cells = table[i]
    if (cells.every((cell) => cell.trim() === '')) continue
    const cell = (name: string) => (index(name) >= 0 ? (cells[index(name)] ?? '').trim() : '')
    rows.push({
      line: i + 1,
      importKey: cell('manufacturer_part_number') || cell('import_key'),
      assemblyLetter: cell('assembly_letter'),
      picture: cell('picture'),
      categoryCode: cell('category_code'),
      colorCode: cell('color_code'),
      sizeCode: cell('size_code'),
      name: cell('name'),
      description: cell('description'),
      uom: cell('uom'),
      reorderPoint: cell('reorder_point'),
      reorderQty: cell('reorder_qty'),
      status: cell('status'),
      notes: cell('notes'),
    })
  }
  if (rows.length === 0) return { rows: [], error: 'The file has no part rows' }
  return { rows, error: null }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += char
      continue
    }
    if (char === '"') quoted = true
    else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (char !== '\r') cell += char
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}
