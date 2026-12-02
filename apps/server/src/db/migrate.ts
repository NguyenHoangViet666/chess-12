import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

export async function runMigrations(databaseUrl: string): Promise<void> {
  const dir = dirname(fileURLToPath(import.meta.url))
  const sqlPath = resolve(dir, '../../drizzle/0000_initial.sql')
  const sqlText = readFileSync(sqlPath, 'utf8')

  const conn = await mysql.createConnection({
    uri: databaseUrl,
    multipleStatements: true,
    timezone: 'Z',
  })
  try {
    await conn.query(sqlText)
  } finally {
    await conn.end()
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  const url = process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_URL must be set to run MySQL migrations.')
    process.exit(1)
  }
  runMigrations(url)
    .then(() => {
      console.log('MySQL schema migration applied cleanly.')
    })
    .catch(err => {
      console.error('Migration failed:', err)
      process.exit(1)
    })
}
