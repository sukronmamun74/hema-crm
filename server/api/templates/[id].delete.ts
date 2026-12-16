import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'channels:manage')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const rows = await withWorkspace(user.workspaceId, tx => tx.delete(schema.messageTemplates).where(eq(schema.messageTemplates.id, id)).returning({ id: schema.messageTemplates.id }))
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'Tidak ditemukan' })
  await audit(event, { action: 'template.deleted', targetType: 'template', targetId: id })
  return { ok: true }
})
