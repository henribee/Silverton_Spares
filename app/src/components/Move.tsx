import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { movePart, qtyAt, resolveLocation, resolvePart, type LocationRow, type PartMatch } from '../lib/inventory'
import { Scanner } from './Scanner'

type Notice = { tone: 'ok' | 'err'; text: string }

export function Move({ onBack }: { onBack?: () => void }) {
  const [from, setFrom] = useState<LocationRow | null>(null)
  const [to, setTo] = useState<LocationRow | null>(null)
  const [part, setPart] = useState<PartMatch | null>(null)
  const [choices, setChoices] = useState<PartMatch[] | null>(null)
  const [onHand, setOnHand] = useState<number | null>(null)
  const [qty, setQty] = useState('1')
  const [draft, setDraft] = useState('')
  const [scanning, setScanning] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!from || !part) {
      setOnHand(null)
      return
    }
    void qtyAt(part.part_id, from.id)
      .then(setOnHand)
      .catch(() => setOnHand(null))
  }, [from, part])

  const acceptFrom = useCallback(async (code: string) => {
    setNotice(null)
    setBusy(true)
    try {
      const found = await resolveLocation(code)
      if (found.length === 0) {
        setNotice({ tone: 'err', text: `Unknown location ${code}` })
        return
      }
      setFrom(found[0])
      setTo(null)
      setPart(null)
      setChoices(null)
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
        setNotice({ tone: 'err', text: `${code} is not in the catalog. Receive it before moving it.` })
        return
      }
      if (found.length > 1) {
        setPart(null)
        setTo(null)
        setChoices(found)
        return
      }
      setChoices(null)
      setTo(null)
      setPart(found[0])
      setQty('1')
      setDraft('')
    } catch (reason) {
      setNotice({ tone: 'err', text: reason instanceof Error ? reason.message : 'Could not find that part' })
    } finally {
      setBusy(false)
    }
  }, [])

  const acceptTo = useCallback(
    async (code: string) => {
      if (!from) return
      setNotice(null)
      setBusy(true)
      try {
        const found = await resolveLocation(code)
        if (found.length === 0) {
          setNotice({ tone: 'err', text: `Unknown location ${code}` })
          return
        }
        if (found[0].id === from.id) {
          setNotice({ tone: 'err', text: 'Choose a different location' })
          return
        }
        setTo(found[0])
        setDraft('')
      } catch (reason) {
        setNotice({ tone: 'err', text: reason instanceof Error ? reason.message : 'Could not find that location' })
      } finally {
        setBusy(false)
      }
    },
    [from],
  )

  async function onSubmitCode(event: FormEvent) {
    event.preventDefault()
    const code = draft.trim()
    if (!code) return
    if (!from) await acceptFrom(code)
    else if (!part) await acceptPart(code)
    else await acceptTo(code)
  }

  async function onConfirm() {
    if (!from || !part || !to) return
    const amount = Number(qty)
    if (!Number.isInteger(amount) || amount < 1) {
      setNotice({ tone: 'err', text: 'Quantity is a whole number, at least 1' })
      return
    }
    if (onHand !== null && amount > onHand) {
      setNotice({ tone: 'err', text: `Only ${onHand} on hand at ${from.code}` })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      await movePart(part.part_id, from.id, to.id, amount)
      setNotice({
        tone: 'ok',
        text: `Moved ${amount} of ${part.part_name} from ${from.code} to ${to.code}`,
      })
      setPart(null)
      setChoices(null)
      setTo(null)
      setQty('1')
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Move failed'
      setNotice({
        tone: 'err',
        text: message.toLowerCase().includes('insufficient') && onHand !== null
          ? `Only ${onHand} on hand at ${from.code}`
          : message,
      })
    } finally {
      setBusy(false)
    }
  }

  const onScan = useCallback(
    (value: string) => {
      setScanning(false)
      if (!from) void acceptFrom(value)
      else if (!part) void acceptPart(value)
      else void acceptTo(value)
    },
    [acceptFrom, acceptPart, acceptTo, from, part],
  )

  const prompt = !from ? 'Source location' : !part ? 'Manufacturer number, SKU, or alias' : 'Destination location'
  const otherWarehouse = from && to && warehouseOf(from.code) !== warehouseOf(to.code)

  return (
    <div className="flex flex-1 flex-col gap-4">
      {onBack ? (
        <button type="button" className="self-start text-base" onClick={onBack}>
          Back
        </button>
      ) : null}
      <p>Scan or type the source location and the part, then the quantity and the new location.</p>

      {from ? (
        <LocationCard
          label="From"
          location={from}
          onChange={() => {
            setFrom(null)
            setTo(null)
            setPart(null)
            setChoices(null)
            setNotice(null)
          }}
        />
      ) : (
        <p className="text-lg">Start with the location the part is leaving. Receiving works here.</p>
      )}

      <form className="flex gap-2" onSubmit={onSubmitCode}>
        <input
          className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-3 text-lg"
          placeholder={prompt}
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
                setTo(null)
                setQty('1')
              }}
            >
              <span className="block font-semibold">{choice.part_name}</span>
              <span className="text-sm">{choice.silverton_sku}</span>
            </button>
          ))}
        </div>
      ) : null}

      {part && from ? (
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
            At {from.code}: <span className="font-semibold tabular-nums">{onHand ?? '…'}</span>
          </p>
          <button
            type="button"
            className="mt-2 text-sm underline"
            onClick={() => {
              setPart(null)
              setTo(null)
              setChoices(null)
            }}
          >
            Change part
          </button>
          <label className="mt-3 flex items-center justify-between gap-3 text-lg">
            Quantity
            <input
              className="w-28 rounded-xl border border-line px-3 py-2 text-right text-2xl tabular-nums"
              inputMode="numeric"
              value={qty}
              onChange={(event) => setQty(event.target.value)}
            />
          </label>
        </div>
      ) : null}

      {to ? (
        <LocationCard
          label="To"
          location={to}
          onChange={() => {
            setTo(null)
            setNotice(null)
          }}
        />
      ) : null}
      {otherWarehouse ? <p>These locations are in different warehouses.</p> : null}

      {part && from ? (
        <button
          type="button"
          className="w-full rounded-xl bg-blue px-4 py-3 text-lg font-semibold text-paper disabled:opacity-60"
          onClick={() => void onConfirm()}
          disabled={busy || !to}
        >
          {busy ? 'Saving…' : 'Move'}
        </button>
      ) : null}

      {notice ? <p className={notice.tone === 'ok' ? 'text-pine' : 'text-danger'}>{notice.text}</p> : null}
      {scanning ? <Scanner onScan={onScan} onClose={() => setScanning(false)} /> : null}
    </div>
  )
}

function LocationCard({
  label,
  location,
  onChange,
}: {
  label: string
  location: LocationRow
  onChange: () => void
}) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3">
      <p className="text-sm">{label}</p>
      <p className="text-xl font-semibold">{location.name || location.code}</p>
      <p className="text-sm">{location.code}</p>
      <button type="button" className="mt-2 text-sm underline" onClick={onChange}>
        Change
      </button>
    </div>
  )
}

function warehouseOf(code: string) {
  return code.split('-')[0]?.toUpperCase() ?? ''
}
