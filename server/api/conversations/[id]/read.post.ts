import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  await withWorkspace(user.workspaceId, async (tx) => {
    const conv = await loadConversation(tx, user, id)
    if (conv.unreadCount) await tx.update(schema.conversations).set({ unreadCount: 0 }).where(eq(schema.conversations.id, conv.id))
  })
  return { ok: true }
})
