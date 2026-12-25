import { createContext, use, useCallback, useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router'
import type { User } from '../shared/tickets.ts'
import { ApiError, api } from './api.ts'
import { LoginPage } from './pages/LoginPage.tsx'
import { NewTicketPage } from './pages/NewTicketPage.tsx'
import { TicketListPage } from './pages/TicketListPage.tsx'
import { TicketPage } from './pages/TicketPage.tsx'

interface Session { user: User; signOut: () => Promise<void> }
const SessionContext = createContext<Session | null>(null)

/** The signed-in user. Only used inside pages that require sign-in. */
export function useSession(): Session {
  const session = use(SessionContext)
  if (!session) throw new Error('useSession must be used inside a signed-in page')
  return session
}

export function App() {
  // undefined: still asking the server; null: signed out.
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.me().then(setUser, (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) setUser(null)
      else setError('Support Desk can’t reach its server. Refresh the page to try again.')
    })
  }, [])

  const signOut = useCallback(async () => {
    await api.logout()
    setUser(null)
  }, [])

  if (error) return <p role="alert" className="page-message">{error}</p>
  if (user === undefined) return <p className="page-message">Loading…</p>
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage onSignIn={setUser} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  return (
    <SessionContext value={{ user, signOut }}>
      <Layout>
        <Routes>
          <Route path="/" element={<TicketListPage />} />
          <Route path="/tickets/new" element={<NewTicketPage />} />
          <Route path="/tickets/:id" element={<TicketPage />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="*" element={<p className="page-message">That page doesn’t exist. <Link to="/">Back to tickets</Link></p>} />
        </Routes>
      </Layout>
    </SessionContext>
  )
}

function Layout({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useSession()
  const navigate = useNavigate()
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <Link to="/" className="brand">Support Desk</Link>
        <nav aria-label="Account">
          <span className="who">
            {user.name} <span className="role">{user.role === 'agent' ? 'Agent' : 'Staff'}</span>
          </span>
          <button
            type="button"
            className="link-button"
            onClick={() => void signOut().then(() => navigate('/login'))}
          >
            Sign out
          </button>
        </nav>
      </header>
      <main id="main" className="content">{children}</main>
    </>
  )
}
