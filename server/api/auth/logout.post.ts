import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const ctx = event.context.auth
  if (ctx) {
    await useDb().update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.id, ctx.sid))
    // This browser stops receiving pushes for this account (SEC-PUSH-4).
    await withWorkspace(ctx.user.workspaceId, tx => tx.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.sessionId, ctx.sid)))
    await audit(event, { action: 'user.logout' })
  }
  await clearUserSession(event)
  return { ok: true }
})
