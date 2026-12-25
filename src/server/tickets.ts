import type pg from 'pg'
import { canMove, dueDate, isFinished, label, needsReason } from '../shared/tickets.ts'
import type { Category, Priority, Stats, Status, Ticket, TicketEvent, User } from '../shared/tickets.ts'
import { transaction } from './db.ts'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const SELECT = `
  SELECT t.id, t.title, t.description, t.category, t.priority, t.status,
         r.name AS requester, a.name AS assignee,
         t.created_at AS "createdAt", t.due_at AS "dueAt", t.resolved_at AS "resolvedAt"
  FROM tickets t JOIN users r ON r.id = t.requester_id LEFT JOIN users a ON a.id = t.assignee_id`

const UNFINISHED = `t.status NOT IN ('resolved', 'closed')`

export interface Filters { status?: Status; priority?: Priority; q?: string; overdue?: boolean; page: number }
const PAGE_SIZE = 20

/** Requesters only ever see their own tickets; agents see all of them. */
export async function listTickets(pool: pg.Pool, user: User, f: Filters): Promise<{ tickets: Ticket[]; total: number; pageSize: number }> {
  const where: string[] = []
  const values: unknown[] = []
  const add = (sql: string, value: unknown) => {
    values.push(value)
    where.push(sql.replaceAll('?', `$${values.length}`))
  }
  if (user.role === 'requester') add('t.requester_id = ?', user.id)
  if (f.status) add('t.status = ?', f.status)
  if (f.priority) add('t.priority = ?', f.priority)
  if (f.q) add('(t.title ILIKE ? OR t.description ILIKE ?)', `%${f.q.replace(/[\\%_]/g, '\\$&')}%`)
  if (f.overdue) where.push(`${UNFINISHED} AND t.due_at < now()`)
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const total = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM tickets t ${clause}`, values)
  const { rows } = await pool.query<Ticket>(
    `${SELECT} ${clause} ORDER BY ${UNFINISHED} DESC, t.due_at, t.id
     LIMIT ${PAGE_SIZE} OFFSET $${values.length + 1}`, [...values, (f.page - 1) * PAGE_SIZE])
  return { tickets: rows, total: total.rows[0]!.n, pageSize: PAGE_SIZE }
}

/** 404, not 403, for someone else's ticket: its existence isn't theirs to know. */
export async function getTicket(db: pg.Pool | pg.PoolClient, user: User, id: number): Promise<Ticket> {
  const { rows } = await db.query<Ticket>(
    `${SELECT} WHERE t.id = $1 AND ($2 = 'agent' OR t.requester_id = $3)`, [id, user.role, user.id])
  if (!rows[0]) throw new HttpError(404, 'Ticket not found')
  return rows[0]
}

export async function getEvents(pool: pg.Pool, user: User, id: number): Promise<TicketEvent[]> {
  const { rows } = await pool.query<TicketEvent>(
    `SELECT e.id, e.kind, e.body, u.name AS actor, e.created_at AS "createdAt"
     FROM events e JOIN users u ON u.id = e.actor_id
     WHERE e.ticket_id = $1 AND (e.kind <> 'note' OR $2 = 'agent') ORDER BY e.id`, [id, user.role])
  return rows
}

const addEvent = (db: pg.PoolClient | pg.Pool, ticketId: number, user: User, kind: TicketEvent['kind'], body: string) =>
  db.query('INSERT INTO events (ticket_id, actor_id, kind, body) VALUES ($1, $2, $3, $4)', [ticketId, user.id, kind, body])

export interface NewTicket { title: string; description: string; category: Category; priority: Priority }

export async function createTicket(pool: pg.Pool, user: User, t: NewTicket): Promise<Ticket> {
  return transaction(pool, async (db) => {
    const now = new Date()
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO tickets (title, description, category, priority, requester_id, created_at, due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [t.title, t.description, t.category, t.priority, user.id, now, dueDate(t.priority, now)])
    const id = rows[0]!.id
    await addEvent(db, id, user, 'change', 'Ticket raised')
    return getTicket(db, user, id)
  })
}

export async function addComment(pool: pg.Pool, user: User, id: number, body: string, internal: boolean): Promise<void> {
  if (internal && user.role !== 'agent') throw new HttpError(403, 'Only agents can add internal notes')
  const ticket = await getTicket(pool, user, id)
  if (ticket.status === 'closed') throw new HttpError(409, 'This ticket is closed')
  await addEvent(pool, id, user, internal ? 'note' : 'comment', body)
}

export interface Change { status?: Status; priority?: Priority; assignToMe?: boolean; reason?: string }

export async function changeTicket(pool: pg.Pool, user: User, id: number, change: Change): Promise<Ticket> {
  if (user.role !== 'agent') throw new HttpError(403, 'Only agents can change a ticket')
  return transaction(pool, async (db) => {
    // Lock the row first, so two agents acting at once are checked one after the other.
    await db.query('SELECT 1 FROM tickets WHERE id = $1 FOR UPDATE', [id])
    const ticket = await getTicket(db, user, id)

    if (change.assignToMe) {
      await db.query('UPDATE tickets SET assignee_id = $2 WHERE id = $1', [id, user.id])
      await addEvent(db, id, user, 'change', `Assigned to ${user.name}`)
    }
    if (change.priority && change.priority !== ticket.priority) {
      if (isFinished(ticket.status)) throw new HttpError(409, 'This ticket is already finished')
      await db.query('UPDATE tickets SET priority = $2, due_at = $3 WHERE id = $1',
        [id, change.priority, dueDate(change.priority, new Date(ticket.createdAt))])
      await addEvent(db, id, user, 'change', `Priority: ${label(ticket.priority)} to ${label(change.priority)}`)
    }
    if (change.status) {
      if (!canMove(ticket.status, change.status))
        throw new HttpError(409, `A ticket can't go from ${label(ticket.status)} to ${label(change.status)}`)
      if (needsReason(change.status) && !change.reason)
        throw new HttpError(400, `Say why this ticket is being ${change.status}`)
      await db.query('UPDATE tickets SET status = $2, resolved_at = $3 WHERE id = $1',
        [id, change.status, isFinished(change.status) ? (ticket.resolvedAt ?? new Date()) : null])
      await addEvent(db, id, user, 'change', `Status: ${label(ticket.status)} to ${label(change.status)}`)
      // A resolution is for the requester to read; an escalation is between agents.
      if (change.reason) await addEvent(db, id, user, change.status === 'escalated' ? 'note' : 'comment', change.reason)
    }
    return getTicket(db, user, id)
  })
}

export async function getStats(pool: pg.Pool): Promise<Stats> {
  const { rows } = await pool.query<Stats>(`
    SELECT count(*)::int AS open,
           count(*) FILTER (WHERE t.due_at < now())::int AS overdue,
           count(*) FILTER (WHERE t.assignee_id IS NULL)::int AS unassigned,
           count(*) FILTER (WHERE t.status = 'escalated')::int AS escalated
    FROM tickets t WHERE ${UNFINISHED}`)
  return rows[0]!
}
