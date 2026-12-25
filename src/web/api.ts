import type { Category, Priority, Stats, Status, Ticket, TicketEvent, User } from '../shared/tickets.ts'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, data?.error ?? `Request failed (${response.status})`)
  }
  // Some answers (logout, a new comment) have no body.
  const isJson = response.headers.get('content-type')?.includes('application/json')
  return (isJson ? await response.json() : undefined) as T
}

export interface TicketPage { tickets: Ticket[]; total: number; pageSize: number }
export interface TicketFilters { status?: Status; priority?: Priority; q?: string; overdue?: boolean; page?: number }
export interface NewTicket { title: string; description: string; category: Category; priority: Priority }
export interface TicketChange { status?: Status; priority?: Priority; assignToMe?: boolean; reason?: string }

export function query(filters: TicketFilters): string {
  const params = new URLSearchParams()
  if (filters.status) params.set('status', filters.status)
  if (filters.priority) params.set('priority', filters.priority)
  if (filters.q?.trim()) params.set('q', filters.q.trim())
  if (filters.overdue) params.set('overdue', 'true')
  if (filters.page && filters.page > 1) params.set('page', String(filters.page))
  const text = params.toString()
  return text ? `?${text}` : ''
}

export const api = {
  me: () => call<User>('GET', '/api/me'),
  login: (email: string, password: string) => call<User>('POST', '/api/login', { email, password }),
  logout: () => call<void>('POST', '/api/logout'),
  stats: () => call<Stats>('GET', '/api/stats'),
  tickets: (filters: TicketFilters) => call<TicketPage>('GET', `/api/tickets${query(filters)}`),
  ticket: (id: number) => call<{ ticket: Ticket; events: TicketEvent[] }>('GET', `/api/tickets/${id}`),
  create: (ticket: NewTicket) => call<Ticket>('POST', '/api/tickets', ticket),
  change: (id: number, change: TicketChange) => call<Ticket>('PATCH', `/api/tickets/${id}`, change),
  comment: (id: number, body: string, internal: boolean) =>
    call<void>('POST', `/api/tickets/${id}/comments`, { body, internal }),
}
