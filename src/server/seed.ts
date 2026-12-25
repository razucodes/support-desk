import type pg from 'pg'
import { dueDate } from '../shared/tickets.ts'
import type { Category, Priority, Status } from '../shared/tickets.ts'
import { hashPassword } from './auth.ts'
import { createPool, migrate, transaction } from './db.ts'

/** Made-up demo accounts. They are public on purpose and only ever hold sample data. */
export const DEMO = {
  agent: { email: 'agent@demo.test', name: 'Alex Agent', password: 'demo-agent' },
  requester: { email: 'staff@demo.test', name: 'Sam Staff', password: 'demo-staff' },
  other: { email: 'other@demo.test', name: 'Olive Other', password: 'demo-other' },
}

type Sample = [title: string, description: string, Category, Priority, Status, hoursAgo: number, assigned: boolean]
const SAMPLES: Sample[] = [
  ['Laptop won\'t connect to office Wi-Fi', 'It worked yesterday. It now asks for a password again and again.', 'network', 'high', 'in_progress', 3, true],
  ['Need access to the finance shared folder', 'I started in the finance team on Monday.', 'access', 'normal', 'open', 5, false],
  ['Payroll export fails with error 500', 'Happens for every pay run since this morning\'s update.', 'software', 'urgent', 'escalated', 6, true],
  ['Second monitor flickers', 'It flickers every few minutes when the laptop is docked.', 'hardware', 'low', 'waiting', 30, true],
  ['Printer on level 2 is offline', 'Nobody on the floor can print.', 'hardware', 'normal', 'open', 27, false],
  ['Reset my authenticator app', 'I have a new phone.', 'access', 'high', 'resolved', 50, true],
]

/** Adds the demo accounts and tickets to an empty database. Does nothing if there are users already. */
export async function seed(pool: pg.Pool): Promise<void> {
  await transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(4818)')
    if ((await db.query('SELECT 1 FROM users LIMIT 1')).rowCount) return
    const ids: Record<string, number> = {}
    for (const [key, u] of Object.entries(DEMO)) {
      const { rows } = await db.query<{ id: number }>(
        'INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING id',
        [u.email, u.name, key === 'agent' ? 'agent' : 'requester', await hashPassword(u.password)])
      ids[key] = rows[0]!.id
    }
    for (const [i, [title, description, category, priority, status, hoursAgo, assigned]] of SAMPLES.entries()) {
      const created = new Date(Date.now() - hoursAgo * 3_600_000)
      const requester = i % 2 ? ids.other : ids.requester
      const { rows } = await db.query<{ id: number }>(
        `INSERT INTO tickets (title, description, category, priority, status, requester_id, assignee_id, created_at, due_at, resolved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [title, description, category, priority, status, requester, assigned ? ids.agent : null, created,
          dueDate(priority, created), status === 'resolved' ? new Date(created.getTime() + 3_600_000) : null])
      await db.query(`INSERT INTO events (ticket_id, actor_id, kind, body, created_at) VALUES ($1, $2, 'change', 'Ticket raised', $3)`,
        [rows[0]!.id, requester, created])
    }
  })
}

if (import.meta.main) {
  const pool = createPool()
  await migrate(pool)
  await seed(pool)
  await pool.end()
  console.log('Demo data is ready')
}
