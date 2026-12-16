// Dependencies shared by the Nitro app and the BullMQ worker. Services in server/services/
// import nothing from Nuxt auto-imports so both processes can use them.
import { sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { Redis } from 'ioredis'
import type { Logger } from 'pino'
import type * as schema from '../db/schema'
import type { StorageConfig } from './storage'

/** Empty apiKey = AI disabled; every AI feature then degrades to "not configured". */
export interface AiConfig { apiKey: string, model: string, monthlyBudgetUsd: number, allowedDomains: string[] }

export type AppDb = PostgresJsDatabase<typeof schema>
export type AppTx = Parameters<Parameters<AppDb['transaction']>[0]>[0]

export interface ServiceCtx {
  db: AppDb
  redis: Redis
  log: Logger
  config: {
    encryptionKey: string
    graphVersion: string
    storage: StorageConfig
    production: boolean
    ai: AiConfig
  }
}

/** Transaction with RLS scoped to one workspace (SEC-AZ-3). */
export async function inWorkspace<T>(db: AppDb, workspaceId: string, fn: (tx: AppTx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
    return fn(tx)
  })
}
