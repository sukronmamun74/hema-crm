import { and, asc, eq, gt } from 'drizzle-orm'
import { chatPollSchema } from '#shared/schemas/webchat'

// Widget polling: the visitor's own conversation only, never internal notes or other fields.
export default defineEventHandler(async (event) => {
  const { visitorId, channel } = await requireVisitor(event)
  await enforceRateLimit(event, `chat-poll:${visitorId}`, 40, 60)
  const { after } = await getValidatedQuery(event, chatPollSchema.parse)
  setHeader(event, 'cache-control', 'no-store')
  return withWorkspace(channel.workspaceId, async (tx) => {
    const [conv] = await tx.select({ id: schema.conversations.id }).from(schema.conversations)
      .innerJoin(schema.contacts, eq(schema.contacts.id, schema.conversations.contactId))
      .where(and(eq(schema.contacts.visitorId, visitorId), eq(schema.conversations.channelId, channel.id))).limit(1)
    if (!conv) return { items: [] }
    const m = schema.messages
    const items = await tx.select({ id: m.id, direction: m.direction, body: m.body, createdAt: m.createdAt }).from(m)
      .where(and(eq(m.conversationId, conv.id), eq(m.isInternalNote, false), after ? gt(m.createdAt, new Date(after)) : undefined))
      .orderBy(asc(m.createdAt)).limit(100)
    return { items: items.map(i => ({ id: i.id, mine: i.direction === 'in', body: i.body, createdAt: i.createdAt })) }
  })
})
