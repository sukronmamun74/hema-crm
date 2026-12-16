import { and, asc, count, desc, eq, gte, ilike, isNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { leadListSchema } from '#shared/schemas/crm'

const BOARD_LIMIT = 500
const PAGE_SIZE = 50
const CLOSED_ON_BOARD_DAYS = 30

// FR-LEAD-03 (board) and FR-LEAD-06 (table).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:view')
  const q = await getValidatedQuery(event, leadListSchema.parse)
  const L = schema.leads
  const C = schema.contacts

  return withWorkspace(user.workspaceId, async (tx) => {
    let pipelineId = q.pipelineId
    if (!pipelineId) {
      const [p] = await tx.select({ id: schema.pipelines.id }).from(schema.pipelines).orderBy(desc(schema.pipelines.isDefault), asc(schema.pipelines.createdAt)).limit(1)
      pipelineId = p?.id
    }
    if (!pipelineId) return { pipelineId: null, items: [], total: 0, page: 1, pageSize: PAGE_SIZE }

    const where: (SQL | undefined)[] = [eq(L.pipelineId, pipelineId), isNull(L.deletedAt), leadScope(user)]
    if (q.view === 'board') {
      // Board: every open lead plus recently closed ones, so won/lost columns stay meaningful.
      where.push(or(eq(L.status, 'open'), gte(L.closedAt, new Date(Date.now() - CLOSED_ON_BOARD_DAYS * 86_400_000))))
    } else if (q.status !== 'all') {
      where.push(eq(L.status, q.status))
    }
    if (q.stageId) where.push(eq(L.stageId, q.stageId))
    if (q.owner === 'me') where.push(eq(L.ownerId, user.id))
    else if (q.owner === 'none') where.push(isNull(L.ownerId))
    else if (q.owner) where.push(eq(L.ownerId, q.owner))
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, m => `\\${m}`)}%`
      where.push(or(ilike(C.name, like), ilike(C.phoneE164, like), ilike(L.title, like), ilike(L.product, like)))
    }

    const nextFollowup = sql<Date | null>`(select min(f.due_at) from ${schema.followupTasks} f where f.lead_id = ${L}.id and f.status = 'scheduled')`
    const sortCol = { created: L.createdAt, value: L.valueIdr, score: L.score, stage_age: L.stageEnteredAt }[q.sort]
    const order = q.sort === 'stage_age'
      ? (q.dir === 'desc' ? asc(sortCol) : desc(sortCol)) // oldest stage entry = longest in stage
      : (q.dir === 'desc' ? sql`${sortCol} desc nulls last` : sql`${sortCol} asc nulls last`)

    const base = tx.select({
      id: L.id,
      title: L.title,
      product: L.product,
      valueIdr: L.valueIdr,
      score: L.score,
      status: L.status,
      stageId: L.stageId,
      ownerId: L.ownerId,
      ownerName: schema.users.name,
      tags: L.tags,
      source: L.source,
      stageEnteredAt: L.stageEnteredAt,
      createdAt: L.createdAt,
      contactId: C.id,
      contactName: C.name,
      phone: C.phoneE164,
      optedOut: sql<boolean>`${C.optOutAt} is not null`,
      nextFollowupAt: nextFollowup
    }).from(L)
      .innerJoin(C, eq(C.id, L.contactId))
      .leftJoin(schema.users, eq(schema.users.id, L.ownerId))
      .where(and(...where))

    if (q.view === 'board') {
      const items = await base.orderBy(desc(L.stageEnteredAt)).limit(BOARD_LIMIT)
      return { pipelineId, items: items.map(normalize), total: items.length, page: 1, pageSize: BOARD_LIMIT }
    }
    const items = await base.orderBy(order, desc(L.id)).limit(PAGE_SIZE).offset((q.page - 1) * PAGE_SIZE)
    const [totalRow] = await tx.select({ n: count() }).from(L).innerJoin(C, eq(C.id, L.contactId)).where(and(...where))
    return { pipelineId, items: items.map(normalize), total: totalRow?.n ?? 0, page: q.page, pageSize: PAGE_SIZE }
  })
})

function normalize<T extends { source: unknown, nextFollowupAt: Date | string | null }>(r: T) {
  const source = (r.source ?? {}) as { channel?: string }
  return { ...r, source: source.channel ?? null, nextFollowupAt: r.nextFollowupAt ? new Date(r.nextFollowupAt).toISOString() : null }
}
