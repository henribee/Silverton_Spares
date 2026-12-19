import type { Session } from '@supabase/supabase-js'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Desk } from './components/Desk'
import { FindPart } from './components/FindPart'
import { Receive } from './components/Receive'
import { supabase } from './lib/supabase'

type Screen = 'find' | 'receive'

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
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 py-6">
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
      <p className="mt-2 text-lg">Sign in to find and receive stock.</p>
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
          className="mt-2 rounded-xl bg-blue px-4 py-3 text-lg font-semibold text-paper disabled:opacity-60"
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
  const wide = useWide()
  if (wide) return <Desk email={email} />
  return <Phone email={email} />
}

function useWide() {
  const query = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setWide(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return wide
}

function Phone({ email }: { email: string }) {
  const [screen, setScreen] = useState<Screen>('find')

  return (
    <Shell>
      <header className="mb-6 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm uppercase tracking-wide">Silverton Spares</p>
          <h1 className="text-2xl font-semibold">{screen === 'find' ? 'Find' : 'Receive'}</h1>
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
      {screen === 'find' ? (
        <div className="flex flex-1 flex-col gap-4">
          <FindPart compact />
          <button
            type="button"
            className="rounded-2xl border border-line px-4 py-3 text-lg font-semibold"
            onClick={() => setScreen('receive')}
          >
            Receive
          </button>
        </div>
      ) : (
        <Receive onBack={() => setScreen('find')} />
      )}
    </Shell>
  )
}
