import { and, eq, gt, isNull } from 'drizzle-orm'
import { resetPasswordSchema } from '#shared/schemas/auth'

export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, `reset:ip:${clientIp(event)}`, 10, 15 * 60)
  const { token, password } = await readValidatedBody(event, resetPasswordSchema.parse)

  const db = useDb()
  const [row] = await db.select({ r: schema.passwordResets, u: schema.users })
    .from(schema.passwordResets)
    .innerJoin(schema.users, eq(schema.users.id, schema.passwordResets.userId))
    .where(and(
      eq(schema.passwordResets.tokenHash, sha256(token)),
      isNull(schema.passwordResets.usedAt),
      gt(schema.passwordResets.expiresAt, new Date())
    )).limit(1)
  if (!row) throw createError({ statusCode: 400, statusMessage: 'Tautan tidak valid atau sudah kedaluwarsa' })

  const problem = passwordProblem(password, { email: row.u.email, name: row.u.name })
  if (problem) throw createError({ statusCode: 400, statusMessage: problem })

  const passwordHash = await hashPassword(password)
  await db.transaction(async (tx) => {
    // Claim the token atomically so it can be used only once.
    const claimed = await tx.update(schema.passwordResets).set({ usedAt: new Date() })
      .where(and(eq(schema.passwordResets.id, row.r.id), isNull(schema.passwordResets.usedAt)))
      .returning({ id: schema.passwordResets.id })
    if (!claimed.length) throw createError({ statusCode: 400, statusMessage: 'Tautan sudah dipakai' })
    // Any other outstanding reset link for this user dies with this reset (litar F6).
    await tx.update(schema.passwordResets).set({ usedAt: new Date() })
      .where(and(eq(schema.passwordResets.userId, row.u.id), isNull(schema.passwordResets.usedAt)))
    await tx.update(schema.users).set({
      passwordHash,
      passwordChangedAt: new Date(),
      failedLogins: 0,
      lockedUntil: null
    }).where(eq(schema.users.id, row.u.id))
  })
  // passwordChangedAt invalidates every existing session; revoke them explicitly too.
  await revokeAllSessions(row.u.id)
  await audit(event, { action: 'user.password_reset', workspaceId: row.u.workspaceId, userId: row.u.id })
  await clearUserSession(event)
  return { ok: true }
})
