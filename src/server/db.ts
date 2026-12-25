import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'

export const createPool = (url = process.env.DATABASE_URL ?? 'postgres://desk:desk@localhost:5436/desk') =>
  new pg.Pool({ connectionString: url })

/** Runs `work` in one transaction and rolls back if it throws. */
export async function transaction<T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await work(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

/** Applies each SQL file in migrations/ once, in name order. */
export async function migrate(pool: pg.Pool): Promise<void> {
  const dir = new URL('./migrations/', import.meta.url)
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  await transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(4817)') // two servers starting together must not both migrate
    await db.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)')
    const done = new Set((await db.query<{ name: string }>('SELECT name FROM migrations')).rows.map((r) => r.name))
    for (const file of files.filter((f) => !done.has(f))) {
      await db.query(await readFile(new URL(file, dir), 'utf8'))
      await db.query('INSERT INTO migrations (name) VALUES ($1)', [file])
    }
  })
}
