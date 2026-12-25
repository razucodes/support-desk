import { isFinished, isOverdue, label } from '../../shared/tickets.ts'
import type { Priority, Status, Ticket } from '../../shared/tickets.ts'
import { timeLeft } from '../format.ts'

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge status-${status}`}>{label(status)}</span>
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`badge priority-${priority}`}>{label(priority)}</span>
}

/** "Due in 3 h", "Overdue by 2 h" or "Resolved", read against the given time. */
export function DueLabel({ ticket, now }: { ticket: Pick<Ticket, 'status' | 'dueAt'>; now: Date }) {
  if (isFinished(ticket.status)) return <span className="due muted">{label(ticket.status)}</span>
  const overdue = isOverdue(ticket, now)
  return (
    <span className={`due ${overdue ? 'overdue' : ''}`}>
      {overdue ? `Overdue by ${timeLeft(ticket.dueAt, now)}` : `Due in ${timeLeft(ticket.dueAt, now)}`}
    </span>
  )
}
