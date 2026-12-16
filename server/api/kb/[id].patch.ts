import { eq } from 'drizzle-orm'
import { kbArticleUpdateSchema } from '#shared/schemas/kb'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'ai:manage')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, kbArticleUpdateSchema.parse)
  const [row] = await withWorkspace(user.workspaceId, tx => tx.update(schema.kbArticles).set({ ...body, updatedBy: user.id, updatedAt: new Date() }).where(eq(schema.kbArticles.id, id)).returning())
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Artikel tidak ditemukan' })
  await audit(event, { action: 'kb.update', targetType: 'kb_article', targetId: id, meta: { fields: Object.keys(body) } })
  return row
})
