// Rules shared by the API and the web app, kept free of I/O so they are easy to test.

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const
export const STATUSES = ['open', 'in_progress', 'waiting', 'escalated', 'resolved', 'closed'] as const
export const CATEGORIES = ['hardware', 'software', 'access', 'network'] as const

export type Priority = (typeof PRIORITIES)[number]
export type Status = (typeof STATUSES)[number]
export type Category = (typeof CATEGORIES)[number]
export type Role = 'requester' | 'agent'

export interface User { id: number; name: string; email: string; role: Role }

export interface Ticket {
  id: number
  title: string
  description: string
  category: Category
  priority: Priority
  status: Status
  requester: string
  assignee: string | null
  createdAt: string
  dueAt: string
  resolvedAt: string | null
}

export interface TicketEvent {
  id: number
  kind: 'comment' | 'note' | 'change'
  body: string
  actor: string
  createdAt: string
}

export interface Stats { open: number; overdue: number; unassigned: number; escalated: number }

/** Hours allowed to resolve a ticket, by priority. */
export const SLA_HOURS: Record<Priority, number> = { urgent: 4, high: 8, normal: 24, low: 72 }

export function dueDate(priority: Priority, createdAt: Date): Date {
  return new Date(createdAt.getTime() + SLA_HOURS[priority] * 3_600_000)
}

const NEXT: Record<Status, readonly Status[]> = {
  open: ['in_progress', 'escalated', 'resolved'],
  in_progress: ['waiting', 'escalated', 'resolved'],
  waiting: ['in_progress', 'resolved'],
  escalated: ['in_progress', 'resolved'],
  resolved: ['in_progress', 'closed'],
  closed: [],
}

export const nextStatuses = (from: Status): readonly Status[] => NEXT[from]
export const canMove = (from: Status, to: Status): boolean => NEXT[from].includes(to)

/** Escalating or resolving must say why, so the next person has the context. */
export const needsReason = (to: Status): boolean => to === 'escalated' || to === 'resolved'

export const isFinished = (status: Status): boolean => status === 'resolved' || status === 'closed'

export function isOverdue(ticket: Pick<Ticket, 'status' | 'dueAt'>, now: Date): boolean {
  return !isFinished(ticket.status) && new Date(ticket.dueAt) < now
}

export const label = (value: string): string =>
  (value.charAt(0).toUpperCase() + value.slice(1)).replace('_', ' ')
