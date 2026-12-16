import { eq } from 'drizzle-orm'
import { totpCodeSchema } from '#shared/schemas/auth'

// Regenerate backup codes (old ones stop working). Requires a current TOTP code.
export default defineEventHandler(async (event) => {
  const { user } = requireAuth(event)
  await enforceRateLimit(event, `2fa-backup:${user.id}`, 5, 5 * 60)
  const { code } = await readValidatedBody(event, totpCodeSchema.parse)

  const db = useDb()
  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1)
  if (!row?.totpSecretEnc) throw createError({ statusCode: 400, statusMessage: 'Verifikasi dua langkah belum aktif' })
  const step = checkTotp(decryptSecret(row.totpSecretEnc), code, row.totpLastTimeStep)
  if (step === null) throw createError({ statusCode: 400, statusMessage: 'Kode tidak valid' })

  const codes = newBackupCodes()
  await db.transaction(async (tx) => {
    if (!await claimTotpStep(user.id, step, tx)) throw createError({ statusCode: 400, statusMessage: 'Kode tidak valid' })
    await tx.delete(schema.backupCodes).where(eq(schema.backupCodes.userId, user.id))
    await tx.insert(schema.backupCodes).values(codes.hashes.map(codeHash => ({ userId: user.id, codeHash })))
  })
  await audit(event, { action: 'user.backup_codes_regenerated', targetType: 'user', targetId: user.id })
  setHeader(event, 'Cache-Control', 'no-store')
  return { backupCodes: codes.plain }
})
