import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'pipeline:manage')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const rows = await withWorkspace(user.workspaceId, tx => tx.delete(schema.quickReplies).where(eq(schema.quickReplies.id, id)).returning({ id: schema.quickReplies.id }))
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'Tidak ditemukan' })
  await audit(event, { action: 'quick_reply.deleted', targetType: 'quick_reply', targetId: id })
  return { ok: true }
})
