import { useState, type FormEvent } from 'react'
import { findParts, type PartHit } from '../lib/inventory'
import { Scanner } from './Scanner'

export function FindPart({ compact = false }: { compact?: boolean }) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<PartHit[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)

  async function search(text: string) {
    setBusy(true)
    setError(null)
    try {
      setHits(await findParts(text))
    } catch (reason) {
      setHits(null)
      setError(reason instanceof Error ? reason.message : 'Search failed')
    } finally {
      setBusy(false)
    }
  }

  async function onSearch(event: FormEvent) {
    event.preventDefault()
    await search(query)
  }

  return (
    <section className="flex flex-col gap-4">
      <div>
        {compact ? null : <h1 className="text-2xl font-semibold">Find a part</h1>}
        <p className={compact ? 'text-base' : 'mt-1 text-base'}>
          Scan or type a name, Silverton SKU, or manufacturer number. On hand is shown for the parts that match.
        </p>
      </div>
      <form className="flex gap-2" onSubmit={onSearch}>
        <input
          className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-3 text-lg"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, SKU, or manufacturer number"
          autoFocus
          autoCapitalize="characters"
          autoCorrect="off"
          enterKeyHint="search"
        />
        <button type="submit" className="rounded-xl bg-ink px-4 py-3 font-semibold text-paper" disabled={busy}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>
      <button
        type="button"
        className="rounded-xl border border-ink px-4 py-3 text-lg font-semibold"
        onClick={() => setScanning(true)}
      >
        Scan
      </button>
      {error ? <p className="text-danger">{error}</p> : null}
      {hits && hits.length === 0 ? <p>No parts match.</p> : null}
      {hits && hits.length > 0 && compact ? (
        <ul className="flex flex-col gap-2">
          {hits.map((hit) => (
            <li key={hit.part_id} className="rounded-2xl border border-line bg-card px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-lg font-semibold">{hit.name}</p>
                <p className="text-right">
                  <span className="block text-2xl font-semibold tabular-nums">{hit.on_hand ?? 0}</span>
                  <span className="text-sm">On hand</span>
                </p>
              </div>
              <p className="mt-1 text-sm">{hit.silverton_sku}</p>
              {hit.description ? <p className="mt-1 text-sm">{hit.description}</p> : null}
              {hit.alias_number ? <p className="mt-1 text-sm">{hit.alias_number}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {hits && hits.length > 0 && !compact ? (
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-sm">
              <th className="py-2 pr-3 font-medium">Name</th>
              <th className="py-2 pr-3 font-medium">Description</th>
              <th className="py-2 pr-3 font-medium">Silverton SKU</th>
              <th className="py-2 pr-3 font-medium">Manufacturer number</th>
              <th className="py-2 text-right font-medium">On hand</th>
            </tr>
          </thead>
          <tbody>
            {hits.map((hit) => (
              <tr key={hit.part_id} className="border-b border-line">
                <td className="py-3 pr-3 font-semibold">{hit.name}</td>
                <td className="max-w-md py-3 pr-3">{hit.description ?? ''}</td>
                <td className="py-3 pr-3">{hit.silverton_sku}</td>
                <td className="py-3 pr-3">{hit.alias_number ?? ''}</td>
                <td className="py-3 text-right tabular-nums">{hit.on_hand ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {scanning ? (
        <Scanner
          onScan={(value) => {
            setScanning(false)
            setQuery(value)
            void search(value)
          }}
          onClose={() => setScanning(false)}
        />
      ) : null}
    </section>
  )
}
