import { and, desc, eq, ilike, isNull, lt, or, sql } from 'drizzle-orm'
import { conversationListSchema } from '#shared/schemas/inbox'

const PAGE = 30

// FR-INBOX-01: conversation list with filters, search and cursor paging.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  const q = await getValidatedQuery(event, conversationListSchema.parse)
  const c = schema.conversations
  const k = schema.contacts
  const sortKey = sql<Date>`coalesce(${c.lastMessageAt}, ${c.createdAt})`

  const conds = [conversationScope(user)]
  if (q.filter === 'closed') conds.push(eq(c.status, 'closed'))
  else conds.push(eq(c.status, 'open'))
  if (q.filter === 'mine') conds.push(eq(c.assigneeId, user.id))
  if (q.filter === 'unassigned') conds.push(isNull(c.assigneeId))
  if (q.filter === 'waiting') conds.push(sql`${c.lastInboundAt} is not null and ${c.lastInboundAt} >= ${c.lastMessageAt}`)
  if (q.q) {
    const like = `%${q.q.replace(/[%_\\]/g, m => `\\${m}`)}%`
    conds.push(or(ilike(k.name, like), ilike(k.phoneE164, like)))
  }
  if (q.cursor) conds.push(lt(sortKey, new Date(q.cursor)))

  const rows = await withWorkspace(user.workspaceId, tx => tx.select({
    id: c.id,
    channel: c.channel,
    status: c.status,
    mode: c.mode,
    assigneeId: c.assigneeId,
    unreadCount: c.unreadCount,
    lastMessageAt: c.lastMessageAt,
    lastInboundAt: c.lastInboundAt,
    createdAt: c.createdAt,
    contact: { id: k.id, name: k.name, phone: k.phoneE164, optOutAt: k.optOutAt },
    preview: sql<string | null>`(select coalesce(m.body, case when m.media_key is not null then '[media]' end) from ${schema.messages} m where m.conversation_id = ${c.id} and m.is_internal_note = false order by m.created_at desc limit 1)`,
    previewDirection: sql<'in' | 'out' | null>`(select m.direction from ${schema.messages} m where m.conversation_id = ${c.id} and m.is_internal_note = false order by m.created_at desc limit 1)`
  }).from(c)
    .innerJoin(k, eq(k.id, c.contactId))
    .where(and(...conds))
    .orderBy(desc(sortKey))
    .limit(PAGE + 1))

  const page = rows.slice(0, PAGE).map(r => ({ ...r, preview: r.preview?.slice(0, 140) ?? null }))
  const last = page.at(-1)
  return { items: page, nextCursor: rows.length > PAGE && last ? (last.lastMessageAt ?? last.createdAt).toISOString() : null }
})
