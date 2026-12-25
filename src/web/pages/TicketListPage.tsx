import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PRIORITIES, STATUSES, label } from '../../shared/tickets.ts'
import type { Priority, Stats, Status } from '../../shared/tickets.ts'
import { useSession } from '../App.tsx'
import { type TicketFilters, type TicketPage, api } from '../api.ts'
import { DueLabel, PriorityBadge, StatusBadge } from '../components/Badges.tsx'

/** Filters live in the address bar, so a filtered view can be bookmarked or shared. */
function readFilters(params: URLSearchParams): TicketFilters {
  const status = params.get('status')
  const priority = params.get('priority')
  return {
    status: STATUSES.includes(status as Status) ? (status as Status) : undefined,
    priority: PRIORITIES.includes(priority as Priority) ? (priority as Priority) : undefined,
    q: params.get('q') ?? undefined,
    overdue: params.get('overdue') === 'true',
    page: Math.max(1, Number(params.get('page')) || 1),
  }
}

export function TicketListPage() {
  const { user } = useSession()
  const isAgent = user.role === 'agent'
  const [params, setParams] = useSearchParams()
  const filters = readFilters(params)
  const key = params.toString()
  const [page, setPage] = useState<TicketPage | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState(filters.q ?? '')
  const [now] = useState(() => new Date())

  useEffect(() => {
    let current = true
    api.tickets(readFilters(new URLSearchParams(key))).then(
      (result) => {
        if (!current) return
        setPage(result)
        setError(null)
      },
      (err: Error) => current && setError(err.message),
    )
    if (isAgent) api.stats().then((result) => current && setStats(result), () => {})
    return () => { current = false }
  }, [key, isAgent])

  function update(changes: Record<string, string | undefined>) {
    const next = new URLSearchParams(params)
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value)
      else next.delete(name)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next)
  }

  const pages = page ? Math.max(1, Math.ceil(page.total / page.pageSize)) : 1

  return (
    <>
      <div className="page-head">
        <h1>{isAgent ? 'Ticket queue' : 'My tickets'}</h1>
        <Link to="/tickets/new" className="button">Raise a ticket</Link>
      </div>

      {isAgent && stats && (
        <ul className="stats card" aria-label="Queue summary">
          <li><button type="button" onClick={() => setParams({})}><strong>{stats.open}</strong> open</button></li>
          <li><button type="button" className={stats.overdue ? 'alert' : ''} onClick={() => setParams({ overdue: 'true' })}>
            <strong>{stats.overdue}</strong> overdue</button></li>
          <li><strong>{stats.unassigned}</strong> unassigned</li>
          <li><button type="button" onClick={() => setParams({ status: 'escalated' })}>
            <strong>{stats.escalated}</strong> escalated</button></li>
        </ul>
      )}

      <form className="filters" role="search" onSubmit={(event) => { event.preventDefault(); update({ q: search }) }}>
        <label>
          Search
          <input type="search" value={search} placeholder="Title or description" onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>
          Status
          <select value={filters.status ?? ''} onChange={(e) => update({ status: e.target.value })}>
            <option value="">Any</option>
            {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </label>
        <label>
          Priority
          <select value={filters.priority ?? ''} onChange={(e) => update({ priority: e.target.value })}>
            <option value="">Any</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={!!filters.overdue} onChange={(e) => update({ overdue: e.target.checked ? 'true' : undefined })} />
          Overdue only
        </label>
        <button type="submit" className="secondary">Search</button>
      </form>

      {error && <p role="alert" className="error">{error}</p>}
      {!page && !error && <p className="muted">Loading tickets…</p>}
      {page && page.tickets.length === 0 && (
        <p className="empty">{key ? 'No tickets match these filters.' : 'No tickets yet. Raise one when something isn’t working.'}</p>
      )}

      {page && page.tickets.length > 0 && (
        <div className="card table-card">
          <table className="tickets">
            <thead>
              <tr>
                <th scope="col">Ticket</th>
                {isAgent && <th scope="col">Requester</th>}
                <th scope="col">Assignee</th>
                <th scope="col">Priority</th>
                <th scope="col">Status</th>
                <th scope="col">Due</th>
              </tr>
            </thead>
            <tbody>
              {page.tickets.map((ticket) => (
                <tr key={ticket.id}>
                  <td>
                    <Link to={`/tickets/${ticket.id}`} className="ticket-title">
                      <span className="ticket-id">#{ticket.id}</span> {ticket.title}
                    </Link>
                    <span className="sub">{label(ticket.category)}</span>
                  </td>
                  {isAgent && <td>{ticket.requester}</td>}
                  <td>{ticket.assignee ?? <span className="muted">Unassigned</span>}</td>
                  <td><PriorityBadge priority={ticket.priority} /></td>
                  <td><StatusBadge status={ticket.status} /></td>
                  <td><DueLabel ticket={ticket} now={now} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="table-foot">{page.total} {page.total === 1 ? 'ticket' : 'tickets'}</p>
        </div>
      )}

      {page && pages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" className="secondary" disabled={filters.page === 1}
            onClick={() => update({ page: String((filters.page ?? 1) - 1) })}>Previous</button>
          <span>Page {filters.page} of {pages}</span>
          <button type="button" className="secondary" disabled={filters.page === pages}
            onClick={() => update({ page: String((filters.page ?? 1) + 1) })}>Next</button>
        </nav>
      )}
    </>
  )
}
