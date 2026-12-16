import { asc, desc } from 'drizzle-orm'
import { kbListSchema } from '#shared/schemas/kb'
import { searchKb } from '../../services/ai/kb'

// KB list, or a test search with ?q= that shows exactly what the Responder would get (FR-AI-11).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'ai:manage')
  const { q } = await getValidatedQuery(event, kbListSchema.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    if (q) {
      const hits = await searchKb(tx, q)
      return { items: hits.map(h => ({ ...h, active: true, updatedAt: null })), search: true }
    }
    const items = await tx.select({
      id: schema.kbArticles.id, title: schema.kbArticles.title, body: schema.kbArticles.body, category: schema.kbArticles.category,
      active: schema.kbArticles.active, updatedAt: schema.kbArticles.updatedAt
    }).from(schema.kbArticles).orderBy(asc(schema.kbArticles.category), desc(schema.kbArticles.updatedAt)).limit(500)
    return { items, search: false }
  })
})
