import { useEffect, useState } from 'react'
import {
  catalogChoices,
  importPartRows,
  type PartImportResult,
  type SourceOption,
} from '../lib/inventory'
import { parsePartsCsv } from '../lib/partsCsv'
import { supabase } from '../lib/supabase'
import { FindPart } from './FindPart'
import { LocationLabels } from './LocationLabels'
import { PartLabels } from './PartLabels'
import { Receive } from './Receive'

type Tab = 'find' | 'receive' | 'labels' | 'part-labels'

export function Desk({ email }: { email: string }) {
  const [tab, setTab] = useState<Tab>('find')

  return (
    <div className="min-h-screen">
      <header className="no-print border-b border-line bg-card">
        <div className="no-print mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
          <div>
            <p className="text-lg font-semibold">Silverton Spares</p>
            <p className="truncate text-sm text-ink/70">{email}</p>
          </div>
          <button type="button" className="rounded-full px-3 py-2 text-sm" onClick={() => void supabase!.auth.signOut()}>
            Sign out
          </button>
        </div>
        <nav className="no-print mx-auto flex max-w-5xl gap-2 px-6 pb-4">
          <TabButton current={tab} id="find" onSelect={setTab}>
            Find a part
          </TabButton>
          <TabButton current={tab} id="receive" onSelect={setTab}>
            Receive
          </TabButton>
          <TabButton current={tab} id="labels" onSelect={setTab}>
            Location labels
          </TabButton>
          <TabButton current={tab} id="part-labels" onSelect={setTab}>
            Part labels
          </TabButton>
        </nav>
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-6">
        {tab === 'find' ? (
          <FindPart />
        ) : tab === 'receive' ? (
          <DeskReceive />
        ) : tab === 'part-labels' ? (
          <PartLabels />
        ) : (
          <LocationLabels />
        )}
      </main>
    </div>
  )
}

function TabButton({
  current,
  id,
  onSelect,
  children,
}: {
  current: Tab
  id: Tab
  onSelect: (tab: Tab) => void
  children: string
}) {
  const selected = current === id
  return (
    <button
      type="button"
      className={
        selected
          ? 'rounded-full bg-blue px-4 py-2 font-semibold text-paper'
          : 'rounded-full border border-line px-4 py-2 font-semibold'
      }
      onClick={() => onSelect(id)}
    >
      {children}
    </button>
  )
}

function DeskReceive() {
  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Receive</h1>
        <p>Scan or type a manufacturer number. A number that is not in the catalog can be saved as a new part.</p>
        <Receive />
      </section>
      <PartUpload />
    </div>
  )
}

function PartUpload() {
  const [sources, setSources] = useState<SourceOption[]>([])
  const [sourceId, setSourceId] = useState('')
  const [fileName, setFileName] = useState('')
  const [results, setResults] = useState<PartImportResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void catalogChoices()
      .then((lists) => {
        setSources(lists.sources)
        setSourceId(lists.sources[0]?.id ?? '')
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load sources'))
  }, [])

  async function onFile(file: File) {
    setBusy(true)
    setError(null)
    setResults(null)
    setFileName(file.name)
    try {
      const parsed = parsePartsCsv(await file.text())
      if (parsed.error) {
        setError(parsed.error)
        return
      }
      setResults(await importPartRows(parsed.rows, sourceId || null))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  const saved = results?.filter((row) => row.silvertonSku && !row.error).length ?? 0
  const failed = results?.filter((row) => row.error).length ?? 0

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold">Upload parts</h2>
      <p>
        Use the{' '}
        <a className="underline" href="/parts-upload-template.csv" download>
          parts upload template
        </a>
        . Required columns are manufacturer_part_number, name, category_code, and color_code. Each row creates a new
        part and a new Silverton SKU. The manufacturer number is saved as an unverified alias.
      </p>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Source for manufacturer numbers
        <select
          className="rounded-xl border border-line bg-card px-3 py-3 text-lg"
          value={sourceId}
          onChange={(event) => setSourceId(event.target.value)}
        >
          {sources.length === 0 ? <option value="">No sources yet</option> : null}
          {sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-flex w-fit cursor-pointer rounded-xl bg-blue px-4 py-3 font-semibold text-paper">
        {busy ? 'Uploading…' : 'Choose CSV'}
        <input
          className="sr-only"
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void onFile(file)
          }}
        />
      </label>
      {fileName ? <p className="text-sm">{fileName}</p> : null}
      {error ? <p className="text-danger">{error}</p> : null}
      {results ? (
        <div className="flex flex-col gap-2">
          <p>
            {saved} saved{failed ? `, ${failed} failed` : ''}.
          </p>
          <ul className="flex flex-col gap-1 text-sm">
            {results.map((row) => (
              <li key={row.line}>
                Line {row.line}
                {row.importKey ? ` ${row.importKey}` : ''} {row.name}: {row.error ?? row.silvertonSku}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
