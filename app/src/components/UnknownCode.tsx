import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  catalogChoices,
  createPartFromScan,
  linkScannedAlias,
  searchParts,
  type AliasType,
  type CatalogOption,
  type PartMatch,
  type PartSummary,
  type SourceOption,
} from '../lib/inventory'

const aliasTypes: { value: AliasType; label: string }[] = [
  { value: 'manufacturer', label: 'Manufacturer' },
  { value: 'supplier', label: 'Supplier' },
  { value: 'oem', label: 'OEM' },
  { value: 'legacy', label: 'Legacy' },
  { value: 'barcode', label: 'Barcode' },
  { value: 'customer', label: 'Customer' },
  { value: 'other', label: 'Other' },
]

type Mode = 'ask' | 'create' | 'link'

export function UnknownCode({
  code,
  onCancel,
  onReady,
}: {
  code: string
  onCancel: () => void
  onReady: (part: PartMatch) => void
}) {
  const [mode, setMode] = useState<Mode>('ask')
  const [categories, setCategories] = useState<CatalogOption[]>([])
  const [colors, setColors] = useState<CatalogOption[]>([])
  const [sizes, setSizes] = useState<CatalogOption[]>([])
  const [sources, setSources] = useState<SourceOption[]>([])
  const [categoryId, setCategoryId] = useState('')
  const [colorId, setColorId] = useState('')
  const [sizeId, setSizeId] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [aliasType, setAliasType] = useState<AliasType>('manufacturer')
  const [name, setName] = useState('')
  const [uom, setUom] = useState('each')
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<PartSummary[]>([])
  const [chosen, setChosen] = useState<PartSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancel = false
    void catalogChoices()
      .then((lists) => {
        if (cancel) return
        setCategories(lists.categories)
        setColors(lists.colors)
        setSizes(lists.sizes)
        setSources(lists.sources)
        setCategoryId(lists.categories[0]?.id ?? '')
        setColorId(lists.colors[0]?.id ?? '')
        setSourceId(lists.sources[0]?.id ?? '')
      })
      .catch((reason) => {
        if (!cancel) setError(reason instanceof Error ? reason.message : 'Could not load the lists')
      })
    return () => {
      cancel = true
    }
  }, [])

  async function onCreate(event: FormEvent) {
    event.preventDefault()
    if (!name.trim() || !categoryId || !colorId) {
      setError('Name, category, and color are required')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const part = await createPartFromScan({
        code,
        name,
        categoryId,
        colorId,
        sizeId: sizeId || null,
        uom,
        sourceId: sourceId || null,
        aliasType,
      })
      onReady(part)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the part')
    } finally {
      setBusy(false)
    }
  }

  async function onSearch(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setChosen(null)
    try {
      setMatches(await searchParts(query))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Search failed')
    } finally {
      setBusy(false)
    }
  }

  async function onLink(event: FormEvent) {
    event.preventDefault()
    if (!chosen) return
    setBusy(true)
    setError(null)
    try {
      const sourceName = sources.find((source) => source.id === sourceId)?.name ?? null
      const part = await linkScannedAlias({
        part: chosen,
        code,
        sourceId: sourceId || null,
        aliasType,
        sourceName,
      })
      onReady(part)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not link that number')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card px-4 py-4">
      <p className="text-lg font-semibold">{code} is not in the catalog</p>
      <p className="text-base">Create a new part, or attach this number to a part that already exists.</p>

      {mode === 'ask' ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="rounded-xl bg-pine px-4 py-3 text-lg font-semibold text-paper"
            onClick={() => setMode('create')}
          >
            Create new part
          </button>
          <button
            type="button"
            className="rounded-xl border border-ink px-4 py-3 text-lg font-semibold"
            onClick={() => setMode('link')}
          >
            Link to an existing part
          </button>
          <button type="button" className="self-start text-base underline" onClick={onCancel}>
            Try another code
          </button>
        </div>
      ) : null}

      {mode === 'create' ? (
        <form className="flex flex-col gap-3" onSubmit={onCreate}>
          <Field label="Name">
            <input
              className="w-full rounded-xl border border-line px-3 py-3 text-lg"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </Field>
          <Field label="Category">
            <Select value={categoryId} onChange={setCategoryId} options={categories} />
          </Field>
          <Field label="Color">
            <Select value={colorId} onChange={setColorId} options={colors} />
          </Field>
          <Field label="Size">
            <select
              className="w-full rounded-xl border border-line bg-card px-3 py-3 text-lg"
              value={sizeId}
              onChange={(event) => setSizeId(event.target.value)}
            >
              <option value="">No size</option>
              {sizes.map((size) => (
                <option key={size.id} value={size.id}>
                  {size.code} — {size.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Unit">
            <input
              className="w-full rounded-xl border border-line px-3 py-3 text-lg"
              value={uom}
              onChange={(event) => setUom(event.target.value)}
            />
          </Field>
          <AliasFields
            aliasType={aliasType}
            sourceId={sourceId}
            sources={sources}
            onType={setAliasType}
            onSource={setSourceId}
          />
          <p className="text-sm">The database assigns the Silverton SKU. This number is saved as an unverified alias.</p>
          <button
            type="submit"
            className="rounded-xl bg-pine px-4 py-3 text-lg font-semibold text-paper disabled:opacity-60"
            disabled={busy}
          >
            {busy ? 'Saving…' : 'Save part'}
          </button>
          <button type="button" className="self-start text-base underline" onClick={() => setMode('ask')}>
            Back
          </button>
        </form>
      ) : null}

      {mode === 'link' ? (
        <div className="flex flex-col gap-3">
          <form className="flex gap-2" onSubmit={onSearch}>
            <input
              className="min-w-0 flex-1 rounded-xl border border-line px-3 py-3 text-lg"
              placeholder="Name or Silverton SKU"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button type="submit" className="rounded-xl bg-ink px-4 py-3 font-semibold text-paper" disabled={busy}>
              Search
            </button>
          </form>
          {matches.map((part) => (
            <button
              key={part.id}
              type="button"
              className={`rounded-2xl border px-4 py-3 text-left ${chosen?.id === part.id ? 'border-pine bg-paper' : 'border-line'}`}
              onClick={() => setChosen(part)}
            >
              <span className="block font-semibold">{part.name}</span>
              <span className="text-sm">{part.silverton_sku}</span>
            </button>
          ))}
          {chosen ? (
            <form className="flex flex-col gap-3" onSubmit={onLink}>
              <AliasFields
                aliasType={aliasType}
                sourceId={sourceId}
                sources={sources}
                onType={setAliasType}
                onSource={setSourceId}
              />
              <button
                type="submit"
                className="rounded-xl bg-pine px-4 py-3 text-lg font-semibold text-paper disabled:opacity-60"
                disabled={busy}
              >
                {busy ? 'Saving…' : 'Save alias'}
              </button>
            </form>
          ) : null}
          <button type="button" className="self-start text-base underline" onClick={() => setMode('ask')}>
            Back
          </button>
        </div>
      ) : null}

      {error ? <p className="text-danger">{error}</p> : null}
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-base">
      {label}
      {children}
    </label>
  )
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string
  onChange: (value: string) => void
  options: CatalogOption[]
}) {
  return (
    <select
      className="w-full rounded-xl border border-line bg-card px-3 py-3 text-lg"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      required
    >
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.code} — {option.name}
        </option>
      ))}
    </select>
  )
}

function AliasFields({
  aliasType,
  sourceId,
  sources,
  onType,
  onSource,
}: {
  aliasType: AliasType
  sourceId: string
  sources: SourceOption[]
  onType: (value: AliasType) => void
  onSource: (value: string) => void
}) {
  return (
    <>
      <Field label="Number type">
        <select
          className="w-full rounded-xl border border-line bg-card px-3 py-3 text-lg"
          value={aliasType}
          onChange={(event) => onType(event.target.value as AliasType)}
        >
          {aliasTypes.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Source">
        <select
          className="w-full rounded-xl border border-line bg-card px-3 py-3 text-lg"
          value={sourceId}
          onChange={(event) => onSource(event.target.value)}
        >
          {sources.length === 0 ? <option value="">No sources yet</option> : null}
          {sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
      </Field>
    </>
  )
}
