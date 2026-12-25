import { useState } from 'react'
import { useNavigate } from 'react-router'
import type { User } from '../../shared/tickets.ts'
import { api } from '../api.ts'

// Public sample accounts that only ever hold demo data (see src/server/seed.ts).
const DEMO_ACCOUNTS = [
  { label: 'IT agent', email: 'agent@demo.test', password: 'demo-agent' },
  { label: 'Staff member', email: 'staff@demo.test', password: 'demo-staff' },
]

export function LoginPage({ onSignIn }: { onSignIn: (user: User) => void }) {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSignIn(await api.login(email, password))
      navigate('/')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <h1>Support Desk</h1>
      <p className="muted">Raise an IT problem, or work the queue as an agent.</p>
      <form onSubmit={(event) => void submit(event)} className="card stack">
        <label>
          Email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" autoComplete="current-password" required value={password}
            onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <section className="demo" aria-labelledby="demo-heading">
        <h2 id="demo-heading">Try the demo</h2>
        <ul>
          {DEMO_ACCOUNTS.map((account) => (
            <li key={account.email}>
              <button type="button" className="secondary" onClick={() => {
                setEmail(account.email)
                setPassword(account.password)
              }}>
                Fill in {account.label}
              </button>
              <span className="muted"> {account.email}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
