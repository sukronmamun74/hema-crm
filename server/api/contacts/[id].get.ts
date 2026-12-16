import { and, desc, eq, inArray, or } from 'drizzle-orm'

// 360° profile (FR-CONT-02): summary, conversations, leads, follow-ups, activity.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:view')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    const contact = await loadContact(tx, user, id)
    const conversations = can(user.role, 'inbox:view')
      ? await tx.select({
          id: schema.conversations.id, channel: schema.conversations.channel, status: schema.conversations.status,
          lastMessageAt: schema.conversations.lastMessageAt, assigneeName: schema.users.name, createdAt: schema.conversations.createdAt
        }).from(schema.conversations)
          .leftJoin(schema.users, eq(schema.users.id, schema.conversations.assigneeId))
          .where(and(eq(schema.conversations.contactId, id), conversationScope(user)))
          .orderBy(desc(schema.conversations.createdAt)).limit(20)
      : []
    const leads = await tx.select({
      id: schema.leads.id, title: schema.leads.title, product: schema.leads.product, status: schema.leads.status, valueIdr: schema.leads.valueIdr,
      stageName: schema.stages.name, stageColor: schema.stages.color, createdAt: schema.leads.createdAt, closedAt: schema.leads.closedAt,
      lostReason: schema.leads.lostReason, source: schema.leads.source, ownerName: schema.users.name
    }).from(schema.leads)
      .innerJoin(schema.stages, eq(schema.stages.id, schema.leads.stageId))
      .leftJoin(schema.users, eq(schema.users.id, schema.leads.ownerId))
      .where(and(eq(schema.leads.contactId, id), leadScope(user)))
      .orderBy(desc(schema.leads.createdAt)).limit(20)
    const followups = await tx.select({
      id: schema.followupTasks.id, kind: schema.followupTasks.kind, status: schema.followupTasks.status, dueAt: schema.followupTasks.dueAt,
      message: schema.followupTasks.message, note: schema.followupTasks.note, cancelReason: schema.followupTasks.cancelReason
    }).from(schema.followupTasks).where(eq(schema.followupTasks.contactId, id)).orderBy(desc(schema.followupTasks.dueAt)).limit(30)
    const objectIds = [id, ...leads.map(l => l.id), ...conversations.map(c => c.id)]
    const activities = await tx.select({
      id: schema.activities.id, verb: schema.activities.verb, objectType: schema.activities.objectType, meta: schema.activities.meta,
      at: schema.activities.at, actorType: schema.activities.actorType, actorName: schema.users.name
    }).from(schema.activities)
      .leftJoin(schema.users, eq(schema.users.id, schema.activities.actorId))
      .where(or(and(eq(schema.activities.objectType, 'contact'), eq(schema.activities.objectId, id)), inArray(schema.activities.objectId, objectIds)))
      .orderBy(desc(schema.activities.at)).limit(100)
    return { contact, conversations, leads, followups, activities }
  })
})
