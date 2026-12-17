import { and, asc, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { MAX_SUBSCRIPTIONS_PER_USER, isAllowedPushEndpoint, validPushKeys } from '../../services/push'

const body = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }).strict()
}).strict()

// Register this browser for push (SEC-PUSH-2/3). Bound to the current user AND session.
export default defineEventHandler(async (event) => {
  const { user, sid } = requireAuth(event)
  const b = await readValidatedBody(event, body.parse)
  if (!isAllowedPushEndpoint(b.endpoint)) throw createError({ statusCode: 422, statusMessage: 'Layanan notifikasi browser tidak didukung' })
  if (!validPushKeys(b.keys.p256dh, b.keys.auth)) throw createError({ statusCode: 422, statusMessage: 'Data langganan tidak valid' })
  await enforceRateLimit(event, `push:sub:${user.id}`, 20, 3600)
  await withWorkspace(user.workspaceId, async (tx) => {
    // Same browser, maybe another member earlier: the endpoint now belongs to this user/session.
    await tx.delete(schema.pushSubscriptions).where(and(eq(schema.pushSubscriptions.workspaceId, user.workspaceId), eq(schema.pushSubscriptions.endpoint, b.endpoint)))
    await tx.insert(schema.pushSubscriptions).values({ workspaceId: user.workspaceId, userId: user.id, sessionId: sid, endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth })
    // Keep at most 10 per user: drop the oldest.
    const mine = await tx.select({ id: schema.pushSubscriptions.id }).from(schema.pushSubscriptions)
      .where(and(eq(schema.pushSubscriptions.workspaceId, user.workspaceId), eq(schema.pushSubscriptions.userId, user.id), ne(schema.pushSubscriptions.endpoint, b.endpoint)))
      .orderBy(asc(schema.pushSubscriptions.createdAt))
    const extra = mine.length + 1 - MAX_SUBSCRIPTIONS_PER_USER
    for (const r of mine.slice(0, Math.max(0, extra))) await tx.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, r.id))
  })
  await audit(event, { action: 'push.subscribed', meta: { host: new URL(b.endpoint).hostname } })
  setResponseStatus(event, 201)
  return { ok: true }
})
