import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const ctx = event.context.auth
  if (ctx) {
    await useDb().update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.id, ctx.sid))
    await audit(event, { action: 'user.logout' })
  }
  await clearUserSession(event)
  return { ok: true }
})
