/**
 * Clear a login lockout (litar F4 runbook). Run on the server with the migrate env:
 *   pnpm user:unlock owner@bisnis.com
 * Uses the app role (DML only) and writes an audit log entry.
 */
import { drizzle } from 'drizzle-orm/postgres-js'
import { eq } from 'drizzle-orm'
import postgres from 'postgres'
import * as schema from '../server/db/schema'

async function main() {
  const email = process.argv[2]?.trim().toLowerCase()
  const url = process.env.NUXT_DATABASE_URL
  if (!email) throw new Error('usage: pnpm user:unlock <email>')
  if (!url) throw new Error('NUXT_DATABASE_URL is required')
  const client = postgres(url, { max: 1 })
  const db = drizzle(client, { schema })
  try {
    const [user] = await db.update(schema.users)
      .set({ failedLogins: 0, lockedUntil: null })
      .where(eq(schema.users.email, email))
      .returning({ id: schema.users.id, workspaceId: schema.users.workspaceId })
    if (!user) throw new Error(`no user with email ${email}`)
    await db.insert(schema.auditLogs).values({ workspaceId: user.workspaceId, userId: user.id, action: 'user.unlocked_cli', targetType: 'user', targetId: user.id })
    console.log(`unlocked ${email}`)
  } finally {
    await client.end()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
