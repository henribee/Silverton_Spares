import { useEffect, useState, type FormEvent } from 'react'
import JsBarcode from 'jsbarcode'
import { findParts, type PartHit } from '../lib/inventory'

type LabelSize = '3x2' | '2x1'

const labelSizes: { id: LabelSize; label: string }[] = [
  { id: '3x2', label: '3 × 2 in' },
  { id: '2x1', label: '2 × 1 in' },
]

export function PartLabels() {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<PartHit[] | null>(null)
  const [part, setPart] = useState<PartHit | null>(null)
  const [size, setSize] = useState<LabelSize>('3x2')
  const [copies, setCopies] = useState('1')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const count = copyCount(copies)

  async function onSearch(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setHits(await findParts(query))
    } catch (reason) {
      setHits(null)
      setError(reason instanceof Error ? reason.message : 'Search failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Part labels</h1>
          <p className="mt-1">
            Code 128 of the Silverton SKU, centered, with the SKU and description underneath. Copies start at 1.
          </p>
        </div>
        <form className="flex gap-2" onSubmit={onSearch}>
          <input
            className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-3 text-lg"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name, SKU, or manufacturer number"
          />
          <button type="submit" className="rounded-xl bg-ink px-4 py-3 font-semibold text-paper" disabled={busy}>
            {busy ? 'Searching…' : 'Search'}
          </button>
        </form>
        {error ? <p className="text-danger">{error}</p> : null}
        {hits && hits.length === 0 ? <p>No parts match.</p> : null}
        {hits && hits.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {hits.map((hit) => (
              <li key={hit.part_id}>
                <button
                  type="button"
                  className="w-full rounded-2xl border border-line bg-card px-4 py-3 text-left"
                  onClick={() => setPart(hit)}
                >
                  <span className="block font-semibold">{hit.name}</span>
                  <span className="text-sm">{hit.silverton_sku}</span>
                  {hit.description ? <span className="mt-1 block text-sm">{hit.description}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Size
            <select
              className="rounded-xl border border-line bg-card px-3 py-2 text-base"
              value={size}
              onChange={(event) => setSize(event.target.value as LabelSize)}
            >
              {labelSizes.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Copies
            <input
              className="w-24 rounded-xl border border-line bg-card px-3 py-2 text-base"
              inputMode="numeric"
              value={copies}
              onChange={(event) => setCopies(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="rounded-xl bg-blue px-4 py-2 font-semibold text-paper disabled:opacity-60"
            onClick={() => printLabel(size)}
            disabled={part === null || count === null}
          >
            {count === null ? 'Print labels' : count === 1 ? 'Print 1 label' : `Print ${count} labels`}
          </button>
        </div>
      </div>
      <div className="label-sheet">
        {part && count
          ? Array.from({ length: count }, (_, index) => (
              <PartLabel
                key={`${part.part_id}-${index}`}
                part={part}
                size={size}
                extra={index > 0}
              />
            ))
          : null}
      </div>
    </section>
  )
}

function PartLabel({ part, size, extra }: { part: PartHit; size: LabelSize; extra: boolean }) {
  const [node, setNode] = useState<SVGSVGElement | null>(null)

  useEffect(() => {
    if (!node) return
    JsBarcode(node, part.silverton_sku, {
      format: 'CODE128',
      displayValue: false,
      margin: 8,
      height: size === '2x1' ? 46 : 90,
      width: 2,
      background: '#ffffff',
      lineColor: '#000000',
    })
  }, [node, part.silverton_sku, size])

  const className = [
    'part-label',
    size === '2x1' ? 'part-label-2x1' : '',
    extra ? 'print-copy' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <article className={className}>
      <svg ref={setNode} role="img" aria-label={part.silverton_sku} />
      <p className="part-label-sku">{part.silverton_sku}</p>
      {part.description ? <p className="part-label-description">{part.description}</p> : null}
    </article>
  )
}

function copyCount(value: string) {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1 || count > 100) return null
  return count
}

function printLabel(size: LabelSize) {
  const style = document.createElement('style')
  const page = size === '2x1' ? '2in 1in' : '3in 2in'
  style.textContent = `@page { size: ${page}; margin: 0; }`
  document.head.appendChild(style)
  const cleanup = () => {
    style.remove()
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  window.print()
}
