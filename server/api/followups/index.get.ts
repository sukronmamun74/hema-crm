import { and, asc, desc, eq, gte, lt, ne } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { followupListSchema } from '#shared/schemas/crm'

// FR-FUP-06: Hari ini / Terlambat / Mendatang / Selesai.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:view')
  const q = await getValidatedQuery(event, followupListSchema.parse)
  const F = schema.followupTasks
  const now = new Date()
  const eod = endOfTodayWib(now)
  const where: (SQL | undefined)[] = [followupScope(user)]
  if (q.mine) where.push(eq(F.assigneeId, user.id))
  if (q.bucket === 'overdue') where.push(eq(F.status, 'scheduled'), lt(F.dueAt, now))
  else if (q.bucket === 'today') where.push(eq(F.status, 'scheduled'), gte(F.dueAt, now), lt(F.dueAt, eod))
  else if (q.bucket === 'upcoming') where.push(eq(F.status, 'scheduled'), gte(F.dueAt, eod))
  else where.push(ne(F.status, 'scheduled'), gte(F.updatedAt, new Date(now.getTime() - 14 * 86_400_000)))

  return withWorkspace(user.workspaceId, async (tx) => {
    const items = await tx.select({
      id: F.id, kind: F.kind, status: F.status, dueAt: F.dueAt, message: F.message, note: F.note, cancelReason: F.cancelReason,
      sentAt: F.sentAt, repliedAt: F.repliedAt, leadId: F.leadId, contactId: F.contactId,
      contactName: schema.contacts.name, phone: schema.contacts.phoneE164, leadTitle: schema.leads.title,
      stageName: schema.stages.name, assigneeId: F.assigneeId, assigneeName: schema.users.name
    }).from(F)
      .innerJoin(schema.contacts, eq(schema.contacts.id, F.contactId))
      .leftJoin(schema.leads, eq(schema.leads.id, F.leadId))
      .leftJoin(schema.stages, eq(schema.stages.id, schema.leads.stageId))
      .leftJoin(schema.users, eq(schema.users.id, F.assigneeId))
      .where(and(...where))
      .orderBy(q.bucket === 'done' ? desc(F.updatedAt) : asc(F.dueAt))
      .limit(200)
    return { items }
  })
})
