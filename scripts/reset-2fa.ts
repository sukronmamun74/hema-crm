/**
 * Reset a user's 2FA and sign them out everywhere (incident runbook, scenario E).
 * Run on the server with the app env (NUXT_DATABASE_URL, app role):
 *   pnpm user:reset-2fa owner@bisnis.com [--lock]
 * --lock (account takeover, litar L-DEP-1): also make the current password unusable, so an attacker
 * who knows it cannot sign in first and enrol their own 2FA. The user recovers via "Lupa password".
 * The user must set up 2FA again at next sign-in (owner/admin cannot skip it).
 * Uses the app role (DML only) and writes an audit log entry.
 */
import { randomBytes } from 'node:crypto'
import { drizzle } from 'drizzle-orm/postgres-js'
import { and, eq, isNull } from 'drizzle-orm'
import postgres from 'postgres'
import * as schema from '../server/db/schema'

async function main() {
  const args = process.argv.slice(2)
  const lock = args.includes('--lock')
  const email = args.find(a => !a.startsWith('--'))?.trim().toLowerCase()
  const url = process.env.NUXT_DATABASE_URL
  if (!email) throw new Error('usage: reset-2fa <email> [--lock]')
  if (!url) throw new Error('NUXT_DATABASE_URL is required')
  const client = postgres(url, { max: 1 })
  const db = drizzle(client, { schema })
  try {
    await db.transaction(async (tx) => {
      const [user] = await tx.update(schema.users)
        .set({
          totpSecretEnc: null, totpPendingEnc: null, totpEnabledAt: null, totpLastTimeStep: null,
          // Not a valid argon2 hash: verify() fails for every password until a reset sets a new one.
          ...(lock ? { passwordHash: `!locked:${randomBytes(16).toString('hex')}`, passwordChangedAt: new Date() } : {})
        })
        .where(eq(schema.users.email, email))
        .returning({ id: schema.users.id, workspaceId: schema.users.workspaceId })
      if (!user) throw new Error(`no user with email ${email}`)
      const revoked = await tx.update(schema.sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(schema.sessions.userId, user.id), isNull(schema.sessions.revokedAt)))
        .returning({ id: schema.sessions.id })
      await tx.insert(schema.auditLogs).values({ workspaceId: user.workspaceId, userId: user.id, action: 'user.2fa_reset_cli', targetType: 'user', targetId: user.id, meta: { sessionsRevoked: revoked.length, passwordLocked: lock } })
      console.log(`2FA reset for ${email}; ${revoked.length} session(s) revoked${lock ? '; password disabled until "Lupa password"' : ''}`)
    })
  } finally {
    await client.end()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
