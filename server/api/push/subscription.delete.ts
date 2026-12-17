import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

const body = z.object({ endpoint: z.string().url().max(1000) }).strict()

// Turn off push on this browser (only the caller's own subscription).
export default defineEventHandler(async (event) => {
  const { user } = requireAuth(event)
  const b = await readValidatedBody(event, body.parse)
  await withWorkspace(user.workspaceId, tx => tx.delete(schema.pushSubscriptions).where(and(
    eq(schema.pushSubscriptions.workspaceId, user.workspaceId), eq(schema.pushSubscriptions.userId, user.id), eq(schema.pushSubscriptions.endpoint, b.endpoint)
  )))
  return { ok: true }
})
