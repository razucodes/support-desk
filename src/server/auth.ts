import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { NextFunction, Request, Response } from 'express'
import type pg from 'pg'
import type { User } from '../shared/tickets.ts'

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>
const SESSION_HOURS = 8
const COOKIE = 'session'

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt = '', hash = ''] = stored.split(':')
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'))
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

// Compared against when the email is unknown, so both failures take the same time.
const decoy = hashPassword(randomBytes(16).toString('hex'))

export async function login(pool: pg.Pool, email: string, password: string): Promise<{ user: User; token: string } | null> {
  const { rows } = await pool.query<User & { password_hash: string }>(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = $1', [email.toLowerCase()])
  const row = rows[0]
  const valid = await verifyPassword(password, row?.password_hash ?? (await decoy))
  if (!row || !valid) return null
  const token = randomBytes(32).toString('base64url')
  await pool.query('DELETE FROM sessions WHERE expires_at < now()')
  await pool.query(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))',
    [hashToken(token), row.id, SESSION_HOURS])
  return { user: { id: row.id, name: row.name, email: row.email, role: row.role }, token }
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== 'true',
    maxAge: SESSION_HOURS * 3_600_000,
  })
}

const readToken = (req: Request) =>
  req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)

export async function logout(pool: pg.Pool, req: Request, res: Response): Promise<void> {
  const token = readToken(req)
  if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
  res.clearCookie(COOKIE)
}

/** Puts the signed-in user on res.locals.user, or answers 401. */
export const requireUser = (pool: pg.Pool) => async (req: Request, res: Response, next: NextFunction) => {
  const token = readToken(req)
  const { rows } = token
    ? await pool.query<User>(
        `SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)])
    : { rows: [] }
  if (!rows[0]) return void res.status(401).json({ error: 'Please sign in' })
  res.locals.user = rows[0]
  next()
}
