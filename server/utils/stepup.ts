import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'

/**
 * Step-up check for the most sensitive actions (bulk export, anonymize): a fresh TOTP code even
 * inside a valid session, so a hijacked session cookie alone cannot pull or destroy customer
 * data (security.md, litar 4A). A code can be used only once (shared replay guard with login).
 */
export async function requireStepUp(event: H3Event, user: { id: string, workspaceId: string, twoFactorEnabled: boolean }, code: string) {
  if (!user.twoFactorEnabled) throw createError({ statusCode: 403, statusMessage: 'Aktifkan 2FA dulu untuk tindakan ini' })
  await enforceRateLimit(event, `stepup:${user.id}`, 5, 5 * 60)
  const [row] = await useDb().select({ totpSecretEnc: schema.users.totpSecretEnc, totpLastTimeStep: schema.users.totpLastTimeStep })
    .from(schema.users).where(eq(schema.users.id, user.id)).limit(1)
  const step = row?.totpSecretEnc ? checkTotp(decryptSecret(row.totpSecretEnc), code, row.totpLastTimeStep) : null
  if (step === null || !(await claimTotpStep(user.id, step))) {
    await audit(event, { action: 'user.stepup_failed', workspaceId: user.workspaceId, userId: user.id })
    // 403, not 401: the session itself is still valid and the client must not log out.
    throw createError({ statusCode: 403, statusMessage: 'Kode 2FA salah atau sudah dipakai' })
  }
}
