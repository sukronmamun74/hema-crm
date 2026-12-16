import { and, eq, isNull } from 'drizzle-orm'
import { acceptInviteSchema } from '#shared/schemas/auth'

// FR-AUTH-04: one-time, 48 h invite token → new account.
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, `invite-accept:ip:${clientIp(event)}`, 10, 15 * 60)
  const { token, name, password } = await readValidatedBody(event, acceptInviteSchema.parse)
  const row = await findValidInvite(token)
  if (!row) throw createError({ statusCode: 400, statusMessage: 'Undangan tidak valid atau sudah kedaluwarsa' })

  const problem = passwordProblem(password, { email: row.i.email, name })
  if (problem) throw createError({ statusCode: 400, statusMessage: problem })

  const db = useDb()
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, row.i.email)).limit(1)
  if (existing) throw createError({ statusCode: 409, statusMessage: 'Email ini sudah terdaftar. Silakan masuk.' })

  const passwordHash = await hashPassword(password)
  const user = await db.transaction(async (tx) => {
    const claimed = await tx.update(schema.invites).set({ acceptedAt: new Date() })
      .where(and(eq(schema.invites.id, row.i.id), isNull(schema.invites.acceptedAt)))
      .returning({ id: schema.invites.id })
    if (!claimed.length) throw createError({ statusCode: 400, statusMessage: 'Undangan sudah dipakai' })
    const [u] = await tx.insert(schema.users).values({
      workspaceId: row.i.workspaceId,
      email: row.i.email,
      name,
      role: row.i.role,
      passwordHash
    }).returning()
    return u!
  })
  await audit(event, { action: 'user.invite_accepted', workspaceId: user.workspaceId, userId: user.id, targetType: 'invite', targetId: row.i.id })
  await startSession(event, user)
  return { next: requires2fa(user.role) ? '2fa-setup' as const : 'app' as const }
})
