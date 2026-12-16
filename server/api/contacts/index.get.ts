import { and, arrayContains, count, desc, ilike, isNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { contactListSchema } from '#shared/schemas/crm'

const PAGE_SIZE = 50

// Contact list (FR-CONT-01/02).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:view')
  const q = await getValidatedQuery(event, contactListSchema.parse)
  const C = schema.contacts
  const where: (SQL | undefined)[] = [isNull(C.deletedAt), contactScope(user)]
  if (q.q) {
    const like = `%${q.q.replace(/[\\%_]/g, m => `\\${m}`)}%`
    where.push(or(ilike(C.name, like), ilike(C.phoneE164, like), ilike(C.email, like)))
  }
  if (q.tag) where.push(arrayContains(C.tags, [q.tag]))

  return withWorkspace(user.workspaceId, async (tx) => {
    const items = await tx.select({
      id: C.id, name: C.name, phoneE164: C.phoneE164, email: C.email, tags: C.tags,
      optOutAt: C.optOutAt, anonymizedAt: C.anonymizedAt, createdAt: C.createdAt,
      leadCount: sql<number>`(select count(*)::int from ${schema.leads} l where l.contact_id = ${C}.id and l.deleted_at is null)`,
      openLeadStage: sql<string | null>`(select s.name from ${schema.leads} l join ${schema.stages} s on s.id = l.stage_id where l.contact_id = ${C}.id and l.status = 'open' and l.deleted_at is null order by l.created_at desc limit 1)`,
      lastMessageAt: sql<string | null>`(select max(c.last_message_at) from ${schema.conversations} c where c.contact_id = ${C}.id)`
    }).from(C).where(and(...where))
      .orderBy(desc(C.createdAt), desc(C.id)).limit(PAGE_SIZE).offset((q.page - 1) * PAGE_SIZE)
    const [total] = await tx.select({ n: count() }).from(C).where(and(...where))
    return { items, total: total?.n ?? 0, page: q.page, pageSize: PAGE_SIZE }
  })
})
