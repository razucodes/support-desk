import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { createApp } from '../src/server/app.ts'
import { createPool, migrate } from '../src/server/db.ts'
import { DEMO, seed } from '../src/server/seed.ts'
import { TEST_DATABASE_URL } from './global-setup.ts'

const pool = createPool(TEST_DATABASE_URL)
const app = createApp(pool, { loginLimit: 1_000 })

beforeAll(() => migrate(pool))
beforeEach(async () => {
  await pool.query('TRUNCATE users, sessions, tickets, events RESTART IDENTITY CASCADE')
  await seed(pool)
})
afterAll(() => pool.end())

/** A client that keeps its session cookie between requests, like a browser. */
async function signIn(who: keyof typeof DEMO) {
  const client = request.agent(app)
  await client.post('/api/login').send({ email: DEMO[who].email, password: DEMO[who].password }).expect(200)
  return client
}

const newTicket = { title: 'VPN drops every hour', description: 'Since Monday.', category: 'network', priority: 'high' }

describe('signing in', () => {
  test('a wrong password and an unknown email get the same answer', async () => {
    const wrong = await request(app).post('/api/login').send({ email: DEMO.agent.email, password: 'nope' })
    const unknown = await request(app).post('/api/login').send({ email: 'nobody@demo.test', password: 'nope' })
    expect(wrong.status).toBe(401)
    expect(unknown.body).toEqual(wrong.body)
  })

  test('sets an httpOnly, SameSite=Strict cookie, and email case does not matter', async () => {
    const response = await request(app).post('/api/login')
      .send({ email: DEMO.agent.email.toUpperCase(), password: DEMO.agent.password }).expect(200)
    expect(response.body).toMatchObject({ email: DEMO.agent.email, role: 'agent' })
    expect(response.body).not.toHaveProperty('password_hash')
    expect(response.headers['set-cookie']?.[0]).toMatch(/HttpOnly; SameSite=Strict/)
  })

  test('the API needs a session, and signing out ends it', async () => {
    await request(app).get('/api/tickets').expect(401)
    const staff = await signIn('requester')
    await staff.get('/api/me').expect(200)
    await staff.post('/api/logout').expect(204)
    await staff.get('/api/me').expect(401)
  })

  test('too many attempts are slowed down', async () => {
    const strict = createApp(pool, { loginLimit: 2 })
    const attempt = () => request(strict).post('/api/login').send({ email: 'x@demo.test', password: 'x' })
    await attempt()
    await attempt()
    expect((await attempt()).status).toBe(429)
  })
})

describe('who sees what', () => {
  test('staff see only their own tickets; agents see all of them', async () => {
    const staff = await signIn('requester')
    const agent = await signIn('agent')
    const mine = (await staff.get('/api/tickets')).body
    const all = (await agent.get('/api/tickets')).body
    expect(mine.tickets.every((t: { requester: string }) => t.requester === DEMO.requester.name)).toBe(true)
    expect(all.total).toBeGreaterThan(mine.total)
  })

  test("someone else's ticket is 404, not 403", async () => {
    const other = await signIn('other')
    const { body } = await other.post('/api/tickets').send(newTicket).expect(201)
    const staff = await signIn('requester')
    await staff.get(`/api/tickets/${body.id}`).expect(404)
  })

  test('internal notes are hidden from the requester', async () => {
    const staff = await signIn('requester')
    const agent = await signIn('agent')
    const { body: ticket } = await staff.post('/api/tickets').send(newTicket).expect(201)
    await agent.post(`/api/tickets/${ticket.id}/comments`).send({ body: 'Check the firewall logs', internal: true }).expect(201)
    await agent.post(`/api/tickets/${ticket.id}/comments`).send({ body: 'Looking into it now' }).expect(201)

    const seenByStaff = (await staff.get(`/api/tickets/${ticket.id}`)).body.events.map((e: { body: string }) => e.body)
    expect(seenByStaff).toContain('Looking into it now')
    expect(seenByStaff).not.toContain('Check the firewall logs')
    await staff.post(`/api/tickets/${ticket.id}/comments`).send({ body: 'sneaky', internal: true }).expect(403)
  })

  test('only agents see queue stats and change tickets', async () => {
    const staff = await signIn('requester')
    await staff.get('/api/stats').expect(403)
    await staff.patch('/api/tickets/1').send({ status: 'in_progress' }).expect(403)
    const stats = (await (await signIn('agent')).get('/api/stats')).body
    expect(stats).toEqual({ open: 5, overdue: expect.any(Number), unassigned: 2, escalated: 1 })
  })
})

describe('working a ticket', () => {
  test('raise, assign, escalate, resolve and close, with a full history', async () => {
    const staff = await signIn('requester')
    const agent = await signIn('agent')
    const { body: ticket } = await staff.post('/api/tickets').send(newTicket).expect(201)
    expect(ticket).toMatchObject({ status: 'open', assignee: null, requester: DEMO.requester.name })
    expect(new Date(ticket.dueAt).getTime() - new Date(ticket.createdAt).getTime()).toBe(8 * 3_600_000)

    const path = `/api/tickets/${ticket.id}`
    await agent.patch(path).send({ assignToMe: true, status: 'in_progress' }).expect(200)
    await agent.patch(path).send({ status: 'escalated' }).expect(400) // a reason is required
    await agent.patch(path).send({ status: 'escalated', reason: 'Needs the network team' }).expect(200)
    const resolved = (await agent.patch(path).send({ status: 'resolved', reason: 'Replaced the VPN profile' }).expect(200)).body
    expect(resolved).toMatchObject({ status: 'resolved', assignee: DEMO.agent.name })
    expect(resolved.resolvedAt).not.toBeNull()
    await agent.patch(path).send({ status: 'closed' }).expect(200)

    const events = (await staff.get(path)).body.events.map((e: { body: string }) => e.body)
    expect(events).toEqual([
      'Ticket raised', `Assigned to ${DEMO.agent.name}`, 'Status: Open to In progress', 'Status: In progress to Escalated',
      'Status: Escalated to Resolved', 'Replaced the VPN profile', 'Status: Resolved to Closed',
    ]) // the escalation reason is an internal note, so staff don't see it
    await staff.post(`${path}/comments`).send({ body: 'Thanks!' }).expect(409) // closed
  })

  test('moves that skip a step are refused', async () => {
    const agent = await signIn('agent')
    const { body } = await agent.post('/api/tickets').send(newTicket)
    const response = await agent.patch(`/api/tickets/${body.id}`).send({ status: 'closed' })
    expect(response.status).toBe(409)
    expect(response.body.error).toBe("A ticket can't go from Open to Closed")
  })

  test('changing the priority moves the due time, measured from when it was raised', async () => {
    const agent = await signIn('agent')
    const { body } = await agent.post('/api/tickets').send({ ...newTicket, priority: 'low' })
    const urgent = (await agent.patch(`/api/tickets/${body.id}`).send({ priority: 'urgent' }).expect(200)).body
    expect(new Date(urgent.dueAt).getTime() - new Date(body.createdAt).getTime()).toBe(4 * 3_600_000)
  })

  test('two agents changing a ticket at once cannot both make the same move', async () => {
    const one = await signIn('agent')
    const two = await signIn('agent')
    const { body } = await one.post('/api/tickets').send(newTicket)
    const path = `/api/tickets/${body.id}`
    const results = await Promise.all([
      one.patch(path).send({ status: 'resolved', reason: 'Fixed' }),
      two.patch(path).send({ status: 'resolved', reason: 'Fixed too' }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })
})

describe('the ticket list', () => {
  test('filters by status, priority, overdue and text', async () => {
    const agent = await signIn('agent')
    const list = async (q: string) => (await agent.get(`/api/tickets?${q}`).expect(200)).body.tickets
    expect((await list('status=escalated')).map((t: { title: string }) => t.title)).toEqual(['Payroll export fails with error 500'])
    expect((await list('priority=low')).every((t: { priority: string }) => t.priority === 'low')).toBe(true)
    expect((await list('q=printer')).map((t: { title: string }) => t.title)).toEqual(['Printer on level 2 is offline'])
    expect((await list('q=100%25'))).toEqual([]) // % is matched literally, not as a wildcard
    const overdue = await list('overdue=true')
    expect(overdue.length).toBeGreaterThan(0)
    expect(overdue.every((t: { dueAt: string }) => new Date(t.dueAt) < new Date())).toBe(true)
  })

  test('unfinished tickets come first, soonest due first', async () => {
    const { tickets } = (await (await signIn('agent')).get('/api/tickets')).body
    const finished = tickets.map((t: { status: string }) => ['resolved', 'closed'].includes(t.status))
    expect(finished).toEqual([...finished].sort())
  })
})

describe('bad input', () => {
  test.each([
    [{ ...newTicket, title: '   ' }, 'title: Required'],
    [{ ...newTicket, priority: 'whenever' }, 'priority'],
    [{ ...newTicket, title: 'x'.repeat(121) }, 'title'],
  ])('rejects %o', async (payload, message) => {
    const response = await (await signIn('requester')).post('/api/tickets').send(payload)
    expect(response.status).toBe(400)
    expect(response.body.error).toContain(message)
  })

  test('unknown and malformed ids are handled', async () => {
    const agent = await signIn('agent')
    await agent.get('/api/tickets/999').expect(404)
    await agent.get('/api/tickets/abc').expect(400)
    await agent.get('/api/nothing-here').expect(404)
  })

  test('health check answers without signing in', async () => {
    expect((await request(app).get('/api/health').expect(200)).body).toEqual({ ok: true })
  })
})
