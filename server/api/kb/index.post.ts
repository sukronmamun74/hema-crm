import { kbArticleSchema } from '#shared/schemas/kb'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'ai:manage')
  const body = await readValidatedBody(event, kbArticleSchema.parse)
  const [row] = await withWorkspace(user.workspaceId, tx => tx.insert(schema.kbArticles).values({ ...body, category: body.category || null, workspaceId: user.workspaceId, updatedBy: user.id }).returning())
  await audit(event, { action: 'kb.create', targetType: 'kb_article', targetId: row!.id })
  setResponseStatus(event, 201)
  return row
})
