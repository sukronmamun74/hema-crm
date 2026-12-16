import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

let client: ReturnType<typeof postgres> | undefined
let db: ReturnType<typeof drizzle<typeof schema>> | undefined

/** Lazily-created Postgres client. Returns undefined when no DATABASE_URL is configured. */
export function useSql() {
  const { databaseUrl } = useRuntimeConfig()
  if (!databaseUrl) return undefined
  client ??= postgres(databaseUrl, {
    max: 10,
    idle_timeout: 30,
    connect_timeout: 5
    // TLS is controlled by the URL: use ?sslmode=verify-full in production (security.md §9.3).
  })
  return client
}

export function useDb() {
  const sql = useSql()
  if (!sql) throw createError({ statusCode: 503, statusMessage: 'Database not configured' })
  db ??= drizzle(sql, { schema })
  return db
}
