import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  qtyAt,
  receive,
  receivingLocations,
  resolveLocation,
  resolvePart,
  type LocationRow,
  type PartMatch,
} from '../lib/inventory'
import { Scanner } from './Scanner'
import { UnknownCode } from './UnknownCode'

type Notice = { tone: 'ok' | 'err'; text: string }

export function Receive({ onBack }: { onBack?: () => void }) {
  const [location, setLocation] = useState<LocationRow | null>(null)
  const [quick, setQuick] = useState<LocationRow[]>([])
  const [part, setPart] = useState<PartMatch | null>(null)
  const [choices, setChoices] = useState<PartMatch[] | null>(null)
  const [onHand, setOnHand] = useState<number | null>(null)
  const [qty, setQty] = useState('1')
  const [draft, setDraft] = useState('')
  const [unknownCode, setUnknownCode] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void receivingLocations()
      .then(setQuick)
      .catch(() => setQuick([]))
  }, [])

  useEffect(() => {
    if (!location || !part) {
      setOnHand(null)
      return
    }
    void qtyAt(part.part_id, location.id)
      .then(setOnHand)
      .catch(() => setOnHand(null))
  }, [location, part])

  const acceptLocation = useCallback(async (code: string) => {
    setNotice(null)
    setBusy(true)
    try {
      const found = await resolveLocation(code)
      if (found.length === 0) {
        setNotice({ tone: 'err', text: `Unknown location ${code}` })
        return
      }
      setLocation(found[0])
      setPart(null)
      setChoices(null)
      setUnknownCode(null)
      setDraft('')
    } catch (reason) {
      setNotice({ tone: 'err', text: reason instanceof Error ? reason.message : 'Could not find that location' })
    } finally {
      setBusy(false)
    }
  }, [])

  const acceptPart = useCallback(async (code: string) => {
    setNotice(null)
    setBusy(true)
    try {
      const found = await resolvePart(code)
      if (found.length === 0) {
        setPart(null)
        setChoices(null)
        setUnknownCode(code)
        return
      }
      if (found.length > 1) {
        setPart(null)
        setUnknownCode(null)
        setChoices(found)
        return
      }
      setChoices(null)
      setUnknownCode(null)
      setPart(found[0])
      setQty('1')
      setDraft('')
    } catch (reason) {
      setNotice({ tone: 'err', text: reason instanceof Error ? reason.message : 'Could not find that part' })
    } finally {
      setBusy(false)
    }
  }, [])

  async function onSubmitCode(event: FormEvent) {
    event.preventDefault()
    const code = draft.trim()
    if (!code) return
    if (!location) await acceptLocation(code)
    else await acceptPart(code)
  }

  async function onConfirm() {
    if (!location || !part) return
    const amount = Number(qty)
    if (!Number.isInteger(amount) || amount < 1) {
      setNotice({ tone: 'err', text: 'Quantity is a whole number, at least 1' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      await receive(part.part_id, location.id, amount)
      setNotice({ tone: 'ok', text: `Received ${amount} of ${part.part_name} into ${location.code}` })
      setPart(null)
      setChoices(null)
      setUnknownCode(null)
      setQty('1')
    } catch (reason) {
      setNotice({ tone: 'err', text: reason instanceof Error ? reason.message : 'Receive failed' })
    } finally {
      setBusy(false)
    }
  }

  const onScan = useCallback(
    (value: string) => {
      setScanning(false)
      if (!location) void acceptLocation(value)
      else void acceptPart(value)
    },
    [acceptLocation, acceptPart, location],
  )

  return (
    <div className="flex flex-1 flex-col gap-4">
      {onBack ? (
        <button type="button" className="self-start text-base" onClick={onBack}>
          Back
        </button>
      ) : null}
      {location ? (
        <div className="rounded-2xl border border-line bg-card px-4 py-3">
          <p className="text-sm">Receiving into</p>
          <p className="text-xl font-semibold">{location.name || location.code}</p>
          <p className="text-sm">{location.code}</p>
          <button
            type="button"
            className="mt-2 text-sm underline"
            onClick={() => {
              setLocation(null)
              setPart(null)
              setChoices(null)
              setUnknownCode(null)
            }}
          >
            Change location
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-lg">Choose a receiving location, or scan any location label.</p>
          {quick.map((row) => (
            <button
              key={row.id}
              type="button"
              className="rounded-2xl border border-line bg-card px-4 py-3 text-left"
              onClick={() => void acceptLocation(row.barcode_value)}
            >
              <span className="block text-lg font-semibold">{row.name || row.code}</span>
              <span className="text-sm">{row.code}</span>
            </button>
          ))}
        </div>
      )}

      <form className="flex gap-2" onSubmit={onSubmitCode}>
        <input
          className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-3 text-lg"
          placeholder={location ? 'Manufacturer number' : 'Location code'}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          autoCapitalize="characters"
          autoCorrect="off"
          enterKeyHint="go"
        />
        <button type="submit" className="rounded-xl bg-ink px-4 py-3 font-semibold text-paper" disabled={busy}>
          Go
        </button>
      </form>
      <button
        type="button"
        className="rounded-xl border border-ink px-4 py-3 text-lg font-semibold"
        onClick={() => setScanning(true)}
      >
        Scan
      </button>

      {unknownCode ? (
        <UnknownCode
          code={unknownCode}
          onCancel={() => setUnknownCode(null)}
          onReady={(created) => {
            setUnknownCode(null)
            setChoices(null)
            setPart(created)
            setQty('1')
            setDraft('')
          }}
        />
      ) : null}

      {choices ? (
        <div className="flex flex-col gap-2">
          <p>More than one part matches. Choose one.</p>
          {choices.map((choice) => (
            <button
              key={`${choice.part_id}-${choice.alias_number ?? choice.silverton_sku}`}
              type="button"
              className="rounded-2xl border border-line bg-card px-4 py-3 text-left"
              onClick={() => {
                setPart(choice)
                setChoices(null)
                setQty('1')
              }}
            >
              <span className="block font-semibold">{choice.part_name}</span>
              <span className="text-sm">{choice.silverton_sku}</span>
            </button>
          ))}
        </div>
      ) : null}

      {part && location ? (
        <div className="rounded-2xl border border-line bg-card px-4 py-4">
          <p className="text-xl font-semibold">{part.part_name}</p>
          <p className="text-sm">{part.silverton_sku}</p>
          {part.match_type === 'alias' ? (
            <p className="mt-1 text-sm">
              Alias {part.alias_number}
              {part.verified ? '' : ' (unverified)'}
            </p>
          ) : null}
          <p className="mt-3 text-base">
            Here now: <span className="font-semibold tabular-nums">{onHand ?? '…'}</span>
          </p>
          <label className="mt-3 flex items-center justify-between gap-3 text-lg">
            Quantity
            <input
              className="w-28 rounded-xl border border-line px-3 py-2 text-right text-2xl tabular-nums"
              inputMode="numeric"
              value={qty}
              onChange={(event) => setQty(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="mt-4 w-full rounded-xl bg-blue px-4 py-3 text-lg font-semibold text-paper disabled:opacity-60"
            onClick={() => void onConfirm()}
            disabled={busy}
          >
            {busy ? 'Saving…' : 'Receive'}
          </button>
        </div>
      ) : null}

      {notice ? <p className={notice.tone === 'ok' ? 'text-pine' : 'text-danger'}>{notice.text}</p> : null}

      {scanning ? <Scanner onScan={onScan} onClose={() => setScanning(false)} /> : null}
    </div>
  )
}
