import { and, eq, isNull } from 'drizzle-orm'
import { twoFactorVerifySchema } from '#shared/schemas/auth'

// Second login step: TOTP code or one-time backup code (FR-AUTH-02).
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  const pending = session.secure?.pending2fa
  if (!pending || pending.exp < Date.now()) {
    throw createError({ statusCode: 401, statusMessage: 'Sesi verifikasi habis, silakan masuk ulang' })
  }
  await enforceRateLimit(event, `2fa:ip:${clientIp(event)}`, 10, 60)
  await enforceRateLimit(event, `2fa:${pending.userId}`, 5, 5 * 60)
  await enforceRateLimit(event, `2fa-day:${pending.userId}`, 20, 24 * 60 * 60)
  const { code } = await readValidatedBody(event, twoFactorVerifySchema.parse)

  const db = useDb()
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, pending.userId)).limit(1)
  if (!user?.totpSecretEnc || !user.active || user.deletedAt || isLocked(user)) {
    await clearUserSession(event)
    throw createError({ statusCode: 401, statusMessage: 'Silakan masuk ulang' })
  }

  let method: 'totp' | 'backup' | null = null
  const step = checkTotp(decryptSecret(user.totpSecretEnc), code, user.totpLastTimeStep)
  if (step !== null) {
    if (await claimTotpStep(user.id, step)) method = 'totp'
  } else {
    const [used] = await db.update(schema.backupCodes)
      .set({ usedAt: new Date() })
      .where(and(
        eq(schema.backupCodes.userId, user.id),
        eq(schema.backupCodes.codeHash, sha256(normalizeBackupCode(code))),
        isNull(schema.backupCodes.usedAt)
      ))
      .returning({ id: schema.backupCodes.id })
    if (used) method = 'backup'
  }

  if (!method) {
    await registerAuthFailure(event, user)
    await audit(event, { action: 'user.2fa_failed', workspaceId: user.workspaceId, userId: user.id })
    throw createError({ statusCode: 401, statusMessage: 'Kode tidak valid' })
  }

  await startSession(event, user)
  if (method === 'backup') await audit(event, { action: 'user.backup_code_used', workspaceId: user.workspaceId, userId: user.id })
  return { next: 'app' as const }
})
