import { and, desc, eq } from 'drizzle-orm'

// Lead detail for the slideover: lead, contact, stage history, follow-ups.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:view')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    const lead = await loadLead(tx, user, id)
    const [contact] = await tx.select({
      id: schema.contacts.id, name: schema.contacts.name, phoneE164: schema.contacts.phoneE164, email: schema.contacts.email,
      tags: schema.contacts.tags, optOutAt: schema.contacts.optOutAt
    }).from(schema.contacts).where(eq(schema.contacts.id, lead.contactId)).limit(1)
    const activities = await tx.select({
      id: schema.activities.id, verb: schema.activities.verb, meta: schema.activities.meta, at: schema.activities.at,
      actorType: schema.activities.actorType, actorName: schema.users.name
    }).from(schema.activities)
      .leftJoin(schema.users, eq(schema.users.id, schema.activities.actorId))
      .where(and(eq(schema.activities.objectType, 'lead'), eq(schema.activities.objectId, lead.id)))
      .orderBy(desc(schema.activities.at)).limit(50)
    const followups = await tx.select({
      id: schema.followupTasks.id, kind: schema.followupTasks.kind, status: schema.followupTasks.status, dueAt: schema.followupTasks.dueAt,
      message: schema.followupTasks.message, note: schema.followupTasks.note, cancelReason: schema.followupTasks.cancelReason
    }).from(schema.followupTasks).where(eq(schema.followupTasks.leadId, lead.id)).orderBy(desc(schema.followupTasks.dueAt)).limit(20)
    const [conversation] = await tx.select({ id: schema.conversations.id }).from(schema.conversations)
      .where(and(eq(schema.conversations.contactId, lead.contactId), conversationScope(user)))
      .orderBy(desc(schema.conversations.lastMessageAt)).limit(1)
    return { lead, contact, activities, followups, conversationId: conversation?.id ?? null }
  })
})
