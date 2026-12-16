import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'ai:manage')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const rows = await withWorkspace(user.workspaceId, tx => tx.delete(schema.kbArticles).where(eq(schema.kbArticles.id, id)).returning({ id: schema.kbArticles.id }))
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'Artikel tidak ditemukan' })
  await audit(event, { action: 'kb.delete', targetType: 'kb_article', targetId: id })
  return { ok: true }
})
