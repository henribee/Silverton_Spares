import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Scanner } from './components/Scanner'
import { UnknownCode } from './components/UnknownCode'
import {
  qtyAt,
  receive,
  receivingLocations,
  resolveLocation,
  resolvePart,
  stockTotals,
  type LocationRow,
  type PartMatch,
  type StockTotal,
} from './lib/inventory'
import { supabase } from './lib/supabase'

type Screen = 'home' | 'receive'
type Notice = { tone: 'ok' | 'err'; text: string }

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!supabase) {
      setReady(true)
      return
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!ready) return <Shell><p className="text-lg">Loading…</p></Shell>
  if (!supabase) return <Setup />
  if (!session) return <Login />
  return <SignedIn email={session.user.email ?? 'Signed in'} />
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg flex-col px-4 py-6">
      {children}
    </main>
  )
}

function Setup() {
  return (
    <Shell>
      <h1 className="text-3xl font-semibold tracking-tight">Silverton Spares</h1>
      <p className="mt-4 text-lg leading-relaxed">
        Add <code className="rounded bg-line px-1">SUPABASE_ANON_KEY</code> to <code className="rounded bg-line px-1">app/.env.local</code> and
        restart the dev server. The same name goes in the Cloudflare Pages build environment.
      </p>
    </Shell>
  )
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const { error: signInError } = await supabase!.auth.signInWithPassword({ email, password })
    setBusy(false)
    if (signInError) setError(signInError.message)
  }

  return (
    <Shell>
      <h1 className="text-3xl font-semibold tracking-tight">Silverton Spares</h1>
      <p className="mt-2 text-lg">Sign in to receive and count stock.</p>
      <form className="mt-8 flex flex-col gap-3" onSubmit={onSubmit}>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Email
          <input
            className="rounded-xl border border-line bg-card px-3 py-3 text-lg"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Password
          <input
            className="rounded-xl border border-line bg-card px-3 py-3 text-lg"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error ? <p className="text-danger">{error}</p> : null}
        <button
          className="mt-2 rounded-xl bg-pine px-4 py-3 text-lg font-semibold text-paper disabled:opacity-60"
          type="submit"
          disabled={busy}
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </Shell>
  )
}

function SignedIn({ email }: { email: string }) {
  const [screen, setScreen] = useState<Screen>('home')

  return (
    <Shell>
      <header className="mb-6 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm uppercase tracking-wide">Silverton Spares</p>
          <h1 className="text-2xl font-semibold">{screen === 'home' ? 'On hand' : 'Receive'}</h1>
        </div>
        <button
          type="button"
          className="rounded-full px-3 py-2 text-sm"
          onClick={() => void supabase!.auth.signOut()}
        >
          Sign out
        </button>
      </header>
      <p className="mb-4 truncate text-sm text-ink/70">{email}</p>
      {screen === 'home' ? <Home onReceive={() => setScreen('receive')} /> : <Receive onBack={() => setScreen('home')} />}
    </Shell>
  )
}

function Home({ onReceive }: { onReceive: () => void }) {
  const [rows, setRows] = useState<StockTotal[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void stockTotals()
      .then(setRows)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load stock'))
  }, [])

  return (
    <div className="flex flex-1 flex-col gap-4">
      <button
        type="button"
        className="rounded-2xl bg-pine px-4 py-4 text-xl font-semibold text-paper"
        onClick={onReceive}
      >
        Receive
      </button>
      {error ? <p className="text-danger">{error}</p> : null}
      {rows === null && !error ? <p>Loading stock…</p> : null}
      <ul className="flex flex-col gap-2">
        {(rows ?? []).map((row) => (
          <li key={row.part_id} className="rounded-2xl border border-line bg-card px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-lg font-semibold">{row.name}</p>
              <p className="text-2xl font-semibold tabular-nums">{Number(row.on_hand)}</p>
            </div>
            <p className="mt-1 text-sm">{row.silverton_sku}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Receive({ onBack }: { onBack: () => void }) {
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
      <button type="button" className="self-start text-base" onClick={onBack}>
        Back
      </button>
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
          placeholder={location ? 'Part code' : 'Location code'}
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
            className="mt-4 w-full rounded-xl bg-pine px-4 py-3 text-lg font-semibold text-paper disabled:opacity-60"
            onClick={() => void onConfirm()}
            disabled={busy}
          >
            {busy ? 'Saving…' : 'Receive'}
          </button>
        </div>
      ) : null}

      {notice ? (
        <p className={notice.tone === 'ok' ? 'text-pine' : 'text-danger'}>{notice.text}</p>
      ) : null}

      {scanning ? <Scanner onScan={onScan} onClose={() => setScanning(false)} /> : null}
    </div>
  )
}
