import path from 'node:path'
import express from 'express'
import type { NextFunction, Request, Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import type pg from 'pg'
import { z } from 'zod'
import { CATEGORIES, PRIORITIES, STATUSES } from '../shared/tickets.ts'
import type { User } from '../shared/tickets.ts'
import { login, logout, requireUser, setSessionCookie } from './auth.ts'
import * as tickets from './tickets.ts'

const text = (max: number) => z.string().trim().min(1, 'Required').max(max)
const Login = z.object({ email: z.string().max(200), password: z.string().max(200) })
const NewTicket = z.object({
  title: text(120), description: text(4000), category: z.enum(CATEGORIES), priority: z.enum(PRIORITIES),
})
const Comment = z.object({ body: text(4000), internal: z.boolean().default(false) })
const Change = z.object({
  status: z.enum(STATUSES).optional(), priority: z.enum(PRIORITIES).optional(),
  assignToMe: z.boolean().optional(), reason: text(4000).optional(),
})
const Filters = z.object({
  status: z.enum(STATUSES).optional(), priority: z.enum(PRIORITIES).optional(), q: z.string().trim().max(100).optional(),
  overdue: z.literal('true').transform(() => true).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1),
})
const Id = z.coerce.number().int().positive().max(2_147_483_647)

export function createApp(pool: pg.Pool, options: { loginLimit?: number } = {}) {
  const app = express()
  app.set('trust proxy', 1)
  // upgrade-insecure-requests would break the plain-http copy that docker compose runs locally.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }))
  app.use(express.json({ limit: '50kb' }))

  const me = (res: Response) => res.locals.user as User
  const id = (req: Request) => Id.parse(req.params.id)

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1')
    res.json({ ok: true })
  })

  const limiter = rateLimit({
    windowMs: 15 * 60_000, limit: options.loginLimit ?? 20, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
  })
  app.post('/api/login', limiter, async (req, res) => {
    const { email, password } = Login.parse(req.body)
    const session = await login(pool, email, password)
    if (!session) return void res.status(401).json({ error: 'Wrong email or password' })
    setSessionCookie(res, session.token)
    res.json(session.user)
  })
  app.post('/api/logout', async (req, res) => {
    await logout(pool, req, res)
    res.status(204).end()
  })

  const api = express.Router()
  api.use(requireUser(pool))
  api.get('/me', (_req, res) => void res.json(me(res)))
  api.get('/stats', async (_req, res) => {
    if (me(res).role !== 'agent') throw new tickets.HttpError(403, 'Only agents can see this')
    res.json(await tickets.getStats(pool))
  })
  api.get('/tickets', async (req, res) => void res.json(await tickets.listTickets(pool, me(res), Filters.parse(req.query))))
  api.post('/tickets', async (req, res) =>
    void res.status(201).json(await tickets.createTicket(pool, me(res), NewTicket.parse(req.body))))
  api.get('/tickets/:id', async (req, res) => {
    const ticket = await tickets.getTicket(pool, me(res), id(req))
    res.json({ ticket, events: await tickets.getEvents(pool, me(res), ticket.id) })
  })
  api.patch('/tickets/:id', async (req, res) =>
    void res.json(await tickets.changeTicket(pool, me(res), id(req), Change.parse(req.body))))
  api.post('/tickets/:id/comments', async (req, res) => {
    const { body, internal } = Comment.parse(req.body)
    await tickets.addComment(pool, me(res), id(req), body, internal)
    res.status(201).end()
  })
  api.use((_req, res) => void res.status(404).json({ error: 'Not found' }))
  app.use('/api', api)

  // In production the same server also serves the built web app.
  const web = path.resolve(import.meta.dirname, '../../dist')
  app.use(express.static(web))
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(web, 'index.html')))

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error)
    if (error instanceof z.ZodError) {
      const issue = error.issues[0]!
      return void res.status(400).json({ error: `${issue.path.join('.') || 'request'}: ${issue.message}` })
    }
    const status = (error as { status?: number }).status ?? 500
    if (status >= 500) console.error(error)
    res.status(status).json({ error: status >= 500 ? 'Something went wrong' : (error as Error).message })
  })
  return app
}
