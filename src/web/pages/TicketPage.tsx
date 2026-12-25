import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { PRIORITIES, isFinished, label, needsReason, nextStatuses } from '../../shared/tickets.ts'
import type { Priority, Status, Ticket, TicketEvent } from '../../shared/tickets.ts'
import { useSession } from '../App.tsx'
import { type TicketChange, api } from '../api.ts'
import { DueLabel, PriorityBadge, StatusBadge } from '../components/Badges.tsx'
import { dateTime } from '../format.ts'

const ACTION: Partial<Record<Status, string>> = {
  in_progress: 'Start work', waiting: 'Wait for requester', escalated: 'Escalate', resolved: 'Resolve', closed: 'Close',
}

export function TicketPage() {
  const { id } = useParams()
  const ticketId = Number(id)
  const { user } = useSession()
  const isAgent = user.role === 'agent'
  const [data, setData] = useState<{ ticket: Ticket; events: TicketEvent[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const show = useCallback((result: { ticket: Ticket; events: TicketEvent[] }) => {
    setData(result)
    setError(null)
  }, [])
  /** Reload after a change. Errors go to the form that made the change. */
  const load = useCallback(async () => show(await api.ticket(ticketId)), [ticketId, show])

  useEffect(() => {
    let current = true
    api.ticket(ticketId).then(
      (result) => current && show(result),
      (err: Error) => current && setError(err.message),
    )
    return () => { current = false }
  }, [ticketId, show])

  if (error && !data) return <p role="alert" className="error">{error} <Link to="/">Back to tickets</Link></p>
  if (!data) return <p className="muted">Loading ticket…</p>
  const { ticket, events } = data

  return (
    <>
      <p><Link to="/">← All tickets</Link></p>
      <div className="page-head">
        <h1><span className="ticket-id">#{ticket.id}</span> {ticket.title}</h1>
      </div>
      <div className="ticket-meta">
        <StatusBadge status={ticket.status} />
        <PriorityBadge priority={ticket.priority} />
        <DueLabel ticket={ticket} now={new Date()} />
      </div>

      <div className="ticket-layout">
        <div className="stack">
          <section className="card" aria-labelledby="desc">
            <h2 id="desc" className="small-heading">
              {ticket.requester} raised this on {dateTime(ticket.createdAt)} · {label(ticket.category)}
            </h2>
            <p className="pre">{ticket.description}</p>
          </section>

          <section aria-labelledby="history">
            <h2 id="history">History</h2>
            <ol className="events">
              {events.map((event) => (
                <li key={event.id} className={`event ${event.kind}`}>
                  <p className="small muted">
                    <strong>{event.actor}</strong>
                    {event.kind === 'note' && <span className="badge note">Internal note</span>}
                    {' · '}<time dateTime={event.createdAt}>{dateTime(event.createdAt)}</time>
                  </p>
                  <p className="pre">{event.body}</p>
                </li>
              ))}
            </ol>
          </section>

          {ticket.status !== 'closed' && <CommentForm ticketId={ticket.id} isAgent={isAgent} onSaved={load} />}
        </div>

        <aside className="stack">
          <section className="card">
            <h2 className="small-heading">Details</h2>
            <dl className="details">
              <dt>Assigned to</dt><dd>{ticket.assignee ?? 'Nobody yet'}</dd>
              <dt>Due</dt><dd>{dateTime(ticket.dueAt)}</dd>
              {ticket.resolvedAt && <><dt>Resolved</dt><dd>{dateTime(ticket.resolvedAt)}</dd></>}
            </dl>
          </section>
          {isAgent && <AgentActions ticket={ticket} myName={user.name} onChanged={load} />}
        </aside>
      </div>
    </>
  )
}

function CommentForm({ ticketId, isAgent, onSaved }: { ticketId: number; isAgent: boolean; onSaved: () => Promise<void> }) {
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.comment(ticketId, body, internal)
      setBody('')
      setInternal(false)
      await onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="card stack" aria-label="Add a reply">
      <label>
        {isAgent ? 'Reply or note' : 'Add a reply'}
        <textarea required maxLength={4000} rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      {isAgent && (
        <label className="check">
          <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
          Internal note (only agents can see it)
        </label>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={busy}>{internal ? 'Add note' : 'Send reply'}</button>
    </form>
  )
}

function AgentActions({ ticket, myName, onChanged }: { ticket: Ticket; myName: string; onChanged: () => Promise<void> }) {
  const [pending, setPending] = useState<Status | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function apply(change: TicketChange) {
    setBusy(true)
    setError(null)
    try {
      await api.change(ticket.id, change)
      setPending(null)
      setReason('')
      await onChanged()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function choose(status: Status) {
    if (needsReason(status)) setPending(status)
    else void apply({ status })
  }

  return (
    <section className="card stack" aria-labelledby="actions">
      <h2 id="actions" className="small-heading">Agent actions</h2>
      {ticket.assignee !== myName && !isFinished(ticket.status) && (
        <button type="button" disabled={busy} onClick={() => void apply({ assignToMe: true })}>Assign to me</button>
      )}

      {!pending && (
        <div className="button-row">
          {nextStatuses(ticket.status).map((status) => (
            <button key={status} type="button" className="secondary" disabled={busy} onClick={() => choose(status)}>
              {ACTION[status] ?? label(status)}
            </button>
          ))}
        </div>
      )}

      {pending && (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void apply({ status: pending, reason }) }}>
          <label>
            {pending === 'escalated' ? 'Why escalate? (internal note)' : 'Resolution (the requester will see this)'}
            <textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="button-row">
            <button type="submit" disabled={busy}>{ACTION[pending]}</button>
            <button type="button" className="secondary" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </form>
      )}

      {!isFinished(ticket.status) && (
        <label>
          Priority
          <select value={ticket.priority} disabled={busy}
            onChange={(e) => void apply({ priority: e.target.value as Priority })}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}
          </select>
        </label>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  )
}
