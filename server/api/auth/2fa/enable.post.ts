import { eq } from 'drizzle-orm'
import { totpCodeSchema } from '#shared/schemas/auth'

// Confirm enrolment with a code from the authenticator app; returns backup codes ONCE.
export default defineEventHandler(async (event) => {
  const { user } = requireAuth(event, { allowWithout2fa: true })
  await enforceRateLimit(event, `2fa-enable:${user.id}`, 5, 5 * 60)
  const { code } = await readValidatedBody(event, totpCodeSchema.parse)

  const db = useDb()
  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1)
  if (!row?.totpPendingEnc) throw createError({ statusCode: 400, statusMessage: 'Mulai pengaturan 2FA terlebih dahulu' })

  const step = checkTotp(decryptSecret(row.totpPendingEnc), code)
  if (step === null) throw createError({ statusCode: 400, statusMessage: 'Kode tidak cocok. Pastikan jam di HP sudah benar.' })

  const codes = newBackupCodes()
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({
      totpSecretEnc: row.totpPendingEnc,
      totpPendingEnc: null,
      totpEnabledAt: new Date(),
      totpLastTimeStep: step
    }).where(eq(schema.users.id, user.id))
    await tx.delete(schema.backupCodes).where(eq(schema.backupCodes.userId, user.id))
    await tx.insert(schema.backupCodes).values(codes.hashes.map(codeHash => ({ userId: user.id, codeHash })))
  })
  await audit(event, { action: 'user.2fa_enabled', targetType: 'user', targetId: user.id })
  await setUserSession(event, { user: { ...user, twoFactorEnabled: true } })
  setHeader(event, 'Cache-Control', 'no-store')
  return { backupCodes: codes.plain }
})
