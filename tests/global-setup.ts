import pg from 'pg'

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://desk:desk@localhost:5436/desk_test'

/** Creates the test database once if it's missing. The tests empty its tables, so they never touch `desk`. */
export default async function setup() {
  const url = new URL(TEST_DATABASE_URL)
  const name = url.pathname.slice(1)
  url.pathname = '/postgres'
  const admin = new pg.Client({ connectionString: url.toString() })
  await admin.connect()
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])
    if (!rowCount) await admin.query(`CREATE DATABASE "${name.replaceAll('"', '')}"`)
  } finally {
    await admin.end()
  }
}
