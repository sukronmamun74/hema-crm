import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { reportMessage } from '../services/monitoring'

const MAX_CONSECUTIVE_FAILS = 5

/**
 * Step-up check for the most sensitive actions (bulk export, anonymize): a fresh TOTP code even
 * inside a valid session, so a hijacked session cookie alone cannot pull or destroy customer
 * data (security.md, litar 4A). A code can be used only once (shared replay guard with login).
 * Brute force (litar 4 M-2): 5 per 5 minutes and 15 per day per user; after 5 wrong codes in a
 * row the current session is revoked (not the account, so an attacker cannot lock the owner out)
 * and an alert is raised.
 */
export async function requireStepUp(event: H3Event, user: { id: string, workspaceId: string, twoFactorEnabled: boolean }, code: string) {
  if (!user.twoFactorEnabled) throw createError({ statusCode: 403, statusMessage: 'Aktifkan 2FA dulu untuk tindakan ini' })
  await enforceRateLimit(event, `stepup:${user.id}`, 5, 5 * 60)
  await enforceRateLimit(event, `stepup-day:${user.id}`, 15, 86_400)
  const redis = useServices().redis
  const failKey = `stepup-fail:${user.id}`
  const [row] = await useDb().select({ totpSecretEnc: schema.users.totpSecretEnc, totpLastTimeStep: schema.users.totpLastTimeStep })
    .from(schema.users).where(eq(schema.users.id, user.id)).limit(1)
  const step = row?.totpSecretEnc ? checkTotp(decryptSecret(row.totpSecretEnc), code, row.totpLastTimeStep) : null
  if (step !== null && (await claimTotpStep(user.id, step))) {
    await redis.del(failKey)
    return
  }
  await audit(event, { action: 'user.stepup_failed', workspaceId: user.workspaceId, userId: user.id })
  const fails = await redis.incr(failKey)
  if (fails === 1) await redis.expire(failKey, 86_400)
  if (fails >= MAX_CONSECUTIVE_FAILS) {
    await redis.del(failKey)
    const sid = (await getUserSession(event)).secure?.sid
    if (sid) await useDb().update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.id, sid))
    await clearUserSession(event)
    await audit(event, { action: 'user.stepup_session_revoked', workspaceId: user.workspaceId, userId: user.id })
    reportMessage('Step-up 2FA failed 5 times in a row; session revoked', 'warning', { alert: 'stepup_bruteforce' })
    throw createError({ statusCode: 401, statusMessage: 'Terlalu banyak kode salah. Demi keamanan, silakan masuk ulang.' })
  }
  // 403, not 401: the session itself is still valid and the client must not log out.
  throw createError({ statusCode: 403, statusMessage: 'Kode 2FA salah atau sudah dipakai' })
}
