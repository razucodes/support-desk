import { createContext, use, useCallback, useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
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
  const location = useLocation()
  const here = location.pathname + location.search
  const isAgent = user.role === 'agent'
  const [search, setSearch] = useState('')
  const initials = user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)

  const item = (to: string, text: string, icon: React.ReactNode) => (
    <li>
      <Link to={to} className={`nav-item ${here === to ? 'active' : ''}`} aria-current={here === to ? 'page' : undefined}>
        {icon}<span>{text}</span>
      </Link>
    </li>
  )

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">SD</span>
          <span><strong>Support Desk</strong><span className="brand-sub">IT help desk</span></span>
        </Link>
        <form className="side-search" role="search" aria-label="Find tickets"
          onSubmit={(event) => { event.preventDefault(); navigate(search ? `/?q=${encodeURIComponent(search)}` : '/') }}>
          <Icon d="M11 4a7 7 0 1 0 4.2 12.6l4.1 4.1 1.4-1.4-4.1-4.1A7 7 0 0 0 11 4Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z" />
          <input aria-label="Find tickets" placeholder="Find tickets…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
        <nav aria-label="Main">
          <p className="nav-heading">Tickets</p>
          <ul>
            {item('/', isAgent ? 'All tickets' : 'My tickets', <Icon d="M4 5h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V5Zm2 2v.8a4 4 0 0 1 0 6.4V15h12v-.8a4 4 0 0 1 0-6.4V7H6Z" />)}
            {item('/tickets/new', 'New ticket', <Icon d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z" />)}
          </ul>
          {isAgent && (
            <>
              <p className="nav-heading">Queue</p>
              <ul>
                {item('/?overdue=true', 'Overdue', <Icon d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm-1 2v6l5 3 1-1.7-4-2.4V7h-2Z" />)}
                {item('/?status=escalated', 'Escalated', <Icon d="M12 4 4 12h5v8h6v-8h5l-8-8Z" />)}
                {item('/?status=waiting', 'Waiting on staff', <Icon d="M6 3h12v2l-4 7 4 7v2H6v-2l4-7-4-7V3Zm3 2 3 5.3L15 5H9Z" />)}
                {item('/?status=resolved', 'Resolved', <Icon d="m9.5 16.2-4.2-4.2-1.4 1.4 5.6 5.6 11-11-1.4-1.4-9.6 9.6Z" />)}
              </ul>
            </>
          )}
        </nav>
        <div className="side-user">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <span className="who">
            <strong>{user.name}</strong>
            <span className="brand-sub">{user.role === 'agent' ? 'IT agent' : 'Staff'} · {user.email}</span>
          </span>
          <button type="button" className="ghost" onClick={() => void signOut().then(() => navigate('/login'))}>Sign out</button>
        </div>
      </aside>
      <div className="main-col">
        <header className="topbar">
          <span className="crumbs"><Link to="/">Support Desk</Link> <span aria-hidden="true">/</span> {crumb(location.pathname)}</span>
        </header>
        <main id="main" className="content">{children}</main>
      </div>
    </div>
  )
}

function crumb(path: string): string {
  if (path === '/tickets/new') return 'New ticket'
  const match = /^\/tickets\/(\d+)/.exec(path)
  return match ? `Ticket #${match[1]}` : 'Tickets'
}

function Icon({ d }: { d: string }) {
  return <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d={d} /></svg>
}
