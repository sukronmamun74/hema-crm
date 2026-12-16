import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from '../db/schema'

let client: ReturnType<typeof postgres> | undefined
let db: ReturnType<typeof drizzle<typeof schema>> | undefined

/** Lazily-created Postgres client. Returns undefined when NUXT_DATABASE_URL is not configured. */
export function useSql() {
  const { databaseUrl } = useRuntimeConfig()
  if (!databaseUrl) return undefined
  client ??= postgres(databaseUrl, { max: 10, idle_timeout: 30, connect_timeout: 5 })
  // TLS is controlled by the URL: use ?sslmode=verify-full once the DB is on another host (Fase 3).
  return client
}

export function useDb() {
  const sqlClient = useSql()
  if (!sqlClient) throw createError({ statusCode: 503, statusMessage: 'Database not configured' })
  db ??= drizzle(sqlClient, { schema })
  return db
}

export type Db = ReturnType<typeof useDb>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Run queries on tenant tables inside a transaction scoped to one workspace.
 * Row Level Security only returns/accepts rows of this workspace (SEC-AZ-3).
 * Always pass the workspace id from the server-side session, never from client input.
 */
export async function withWorkspace<T>(workspaceId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return useDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
    return fn(tx)
  })
}

export { schema }
