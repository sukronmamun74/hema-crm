import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:reply')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const { runId } = await readValidatedBody(event, z.object({ runId: z.string().uuid() }).strict().parse)
  await withWorkspace(user.workspaceId, async (tx) => {
    await loadConversation(tx, user, id)
    await tx.update(schema.aiRuns).set({ dismissedAt: new Date() }).where(and(
      eq(schema.aiRuns.id, runId), eq(schema.aiRuns.conversationId, id), isNull(schema.aiRuns.usedAt)
    ))
  })
  return { ok: true }
})
