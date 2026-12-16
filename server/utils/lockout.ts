import type { H3Event } from 'h3'
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm'

export const MAX_FAILS = 5
export const LOCK_MS = 15 * 60 * 1000

/**
 * Count one failed credential attempt (wrong password OR wrong 2FA code) atomically and lock
 * the account after MAX_FAILS. Increment happens in SQL so concurrent requests cannot race
 * the counter (litar F3); 2FA failures count too so the second factor cannot be brute-forced
 * by re-entering the password (litar F2).
 */
export async function registerAuthFailure(event: H3Event, user: { id: string, workspaceId: string }) {
  const db = useDb()
  const [row] = await db.update(schema.users)
    .set({ failedLogins: sql`${schema.users.failedLogins} + 1` })
    .where(eq(schema.users.id, user.id))
    .returning({ n: schema.users.failedLogins })
  if (!row || row.n < MAX_FAILS) return
  const [locked] = await db.update(schema.users)
    .set({ failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) })
    .where(and(eq(schema.users.id, user.id), or(isNull(schema.users.lockedUntil), lt(schema.users.lockedUntil, new Date()))))
    .returning({ id: schema.users.id })
  if (locked) await audit(event, { action: 'user.locked', workspaceId: user.workspaceId, userId: user.id })
}

/**
 * Claim a TOTP time step atomically: only one request can move totp_last_time_step forward to
 * a given step, so a single code cannot be replayed by concurrent requests (litar F1).
 */
export async function claimTotpStep(userId: string, step: number, tx: Db | Tx = useDb()) {
  const [ok] = await tx.update(schema.users)
    .set({ totpLastTimeStep: step })
    .where(and(eq(schema.users.id, userId), or(isNull(schema.users.totpLastTimeStep), lt(schema.users.totpLastTimeStep, step))))
    .returning({ id: schema.users.id })
  return !!ok
}

export function isLocked(user: { lockedUntil: Date | null }) {
  return !!user.lockedUntil && user.lockedUntil > new Date()
}
