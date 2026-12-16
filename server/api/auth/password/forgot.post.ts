import { eq } from 'drizzle-orm'
import { forgotPasswordSchema } from '#shared/schemas/auth'

// FR-AUTH-05. Always answers the same way so it cannot be used to find registered emails.
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, `forgot:ip:${clientIp(event)}`, 5, 15 * 60)
  const { email } = await readValidatedBody(event, forgotPasswordSchema.parse)
  await enforceRateLimit(event, `forgot:email:${email}`, 3, 60 * 60)

  // Resolve before the lookup so a missing NUXT_SITE_URL fails the same way for every email.
  const base = siteUrl(event)
  const db = useDb()
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1)
  if (user && user.active && !user.deletedAt) {
    const token = randomToken()
    await db.insert(schema.passwordResets).values({
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000)
    })
    const link = `${base}/reset-password?token=${token}`
    await sendMail({ to: user.email, subject: 'Atur ulang password HEMA CRM', text: `Buka tautan ini dalam 30 menit: ${link}`, link })
    await audit(event, { action: 'user.password_reset_requested', workspaceId: user.workspaceId, userId: user.id })
  }
  return { ok: true }
})
