import { useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { binLabels, type BinLabel } from '../lib/inventory'

type LabelSize = '3x2' | '2x1'

const labelSizes: { id: LabelSize; label: string }[] = [
  { id: '3x2', label: '3 × 2 in' },
  { id: '2x1', label: '2 × 1 in' },
]

export function LocationLabels() {
  const [labels, setLabels] = useState<BinLabel[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warehouse, setWarehouse] = useState('')
  const [zone, setZone] = useState('')
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [size, setSize] = useState<LabelSize>('3x2')

  useEffect(() => {
    void binLabels()
      .then((rows) => {
        setLabels(rows)
        setWarehouse(rows.find((row) => row.warehouseName === 'Seattle')?.warehouseName ?? rows[0]?.warehouseName ?? '')
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load locations'))
  }, [])

  const warehouses = useMemo(() => unique(labels ?? [], (row) => row.warehouseName), [labels])
  const zones = useMemo(
    () => unique(labels?.filter((row) => row.warehouseName === warehouse) ?? [], (row) => row.zoneName),
    [labels, warehouse],
  )
  const bins = useMemo(
    () =>
      (labels ?? [])
        .filter((row) => row.warehouseName === warehouse && row.zoneName === zone)
        .sort((a, b) => a.binName.localeCompare(b.binName, undefined, { numeric: true })),
    [labels, warehouse, zone],
  )
  const shown = binsInRange(bins, fromId, toId)

  useEffect(() => {
    if (!zones.includes(zone)) setZone(zones[0] ?? '')
  }, [zones, zone])

  useEffect(() => {
    if (!bins.some((row) => row.id === fromId)) setFromId(bins[0]?.id ?? '')
  }, [bins, fromId])

  useEffect(() => {
    if (!bins.some((row) => row.id === toId)) setToId(bins[0]?.id ?? '')
  }, [bins, toId])

  return (
    <section className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Location labels</h1>
          <p className="mt-1">
            Choose a warehouse, zone, and bin range, such as B-001 through B-030. Print sends that range only.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Warehouse
            <select
              className="rounded-xl border border-line bg-card px-3 py-2 text-base"
              value={warehouse}
              onChange={(event) => setWarehouse(event.target.value)}
            >
              {warehouses.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Zone
            <select
              className="rounded-xl border border-line bg-card px-3 py-2 text-base"
              value={zone}
              onChange={(event) => setZone(event.target.value)}
            >
              {zones.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            From
            <select
              className="rounded-xl border border-line bg-card px-3 py-2 text-base"
              value={fromId}
              onChange={(event) => setFromId(event.target.value)}
            >
              {bins.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.binName}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            To
            <select
              className="rounded-xl border border-line bg-card px-3 py-2 text-base"
              value={toId}
              onChange={(event) => setToId(event.target.value)}
            >
              {bins.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.binName}
                </option>
              ))}
            </select>
          </label>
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
          <button
            type="button"
            className="rounded-xl bg-blue px-4 py-2 font-semibold text-paper"
            onClick={() => printLabel(size)}
            disabled={shown.length === 0}
          >
            Print {shown.length === 1 ? '1 label' : `${shown.length} labels`}
          </button>
        </div>
        {error ? <p className="text-danger">{error}</p> : null}
        {labels === null && !error ? <p>Loading locations…</p> : null}
      </div>
      <div className="label-sheet">
        {shown.map((label) => (
          <LabelCard key={label.id} label={label} size={size} />
        ))}
      </div>
    </section>
  )
}

function binsInRange(bins: BinLabel[], fromId: string, toId: string) {
  const from = bins.findIndex((row) => row.id === fromId)
  const to = bins.findIndex((row) => row.id === toId)
  if (from < 0 || to < 0) return []
  const start = Math.min(from, to)
  const end = Math.max(from, to)
  return bins.slice(start, end + 1)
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

function LabelCard({ label, size }: { label: BinLabel; size: LabelSize }) {
  const [src, setSrc] = useState('')

  useEffect(() => {
    let cancel = false
    void QRCode.toDataURL(label.barcodeValue, {
      margin: 0,
      width: 280,
      errorCorrectionLevel: 'M',
    }).then((url) => {
      if (!cancel) setSrc(url)
    })
    return () => {
      cancel = true
    }
  }, [label.barcodeValue])

  return (
    <article className={size === '2x1' ? 'location-label location-label-2x1' : 'location-label'}>
      <div className="location-label-text">
        <p className="location-label-warehouse">{label.warehouseName}</p>
        <p className="location-label-zone">{label.zoneName}</p>
        <p className="location-label-bin">{label.binName}</p>
      </div>
      {src ? <img src={src} alt="" /> : <div className="location-label-qr" />}
    </article>
  )
}

function unique(rows: BinLabel[], pick: (row: BinLabel) => string) {
  return [...new Set(rows.map(pick).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}
