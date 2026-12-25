import { createApp } from './app.ts'
import { createPool, migrate } from './db.ts'
import { seed } from './seed.ts'

// In production the database must be named: falling back to the local development address hides the mistake.
if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Give it the PostgreSQL connection string for this deployment.')
  process.exit(1)
}

const pool = createPool()
await migrate(pool)
if (process.env.SEED_DEMO === 'true') await seed(pool)

const port = Number(process.env.PORT ?? 3000)
const server = createApp(pool).listen(port, () => console.log(`Support Desk is on http://localhost:${port}`))

// Finish requests in progress before the container stops.
process.on('SIGTERM', () => server.close(() => void pool.end().then(() => process.exit(0))))
