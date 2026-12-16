import { asc, desc, eq } from 'drizzle-orm'

// Conversation header + contact + current lead for the right-hand panel.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    const conv = await loadConversation(tx, user, id)
    const [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, conv.contactId)).limit(1)
    const [lead] = await tx.select({
      id: schema.leads.id, title: schema.leads.title, status: schema.leads.status, valueIdr: schema.leads.valueIdr,
      score: schema.leads.score, stageId: schema.leads.stageId, source: schema.leads.source, createdAt: schema.leads.createdAt
    }).from(schema.leads).where(eq(schema.leads.contactId, conv.contactId)).orderBy(desc(schema.leads.createdAt)).limit(1)
    const stages = lead
      ? await tx.select({ id: schema.stages.id, name: schema.stages.name, kind: schema.stages.kind, color: schema.stages.color })
          .from(schema.stages).innerJoin(schema.leads, eq(schema.leads.pipelineId, schema.stages.pipelineId))
          .where(eq(schema.leads.id, lead.id)).orderBy(asc(schema.stages.position))
      : []
    return {
      conversation: conv,
      contact: contact && {
        id: contact.id, name: contact.name, phone: contact.phoneE164, email: contact.email, tags: contact.tags,
        optOutAt: contact.optOutAt, createdAt: contact.createdAt
      },
      lead: lead ?? null,
      stages
    }
  })
})
