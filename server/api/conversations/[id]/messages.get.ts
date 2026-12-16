import { and, desc, eq, lt } from 'drizzle-orm'
import { messageListSchema } from '#shared/schemas/inbox'

const PAGE = 50

// FR-INBOX-03: last 50 messages, older ones via ?before=.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const { before } = await getValidatedQuery(event, messageListSchema.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    await loadConversation(tx, user, id)
    const m = schema.messages
    const rows = await tx.select({
      id: m.id, direction: m.direction, senderType: m.senderType, senderUserId: m.senderUserId, isInternalNote: m.isInternalNote,
      body: m.body, hasMedia: m.mediaKey, mediaMime: m.mediaMime, mediaName: m.mediaName, mediaSize: m.mediaSize,
      templateName: m.templateName, status: m.status, error: m.error, createdAt: m.createdAt, senderName: schema.users.name
    }).from(m)
      .leftJoin(schema.users, eq(schema.users.id, m.senderUserId))
      .where(and(eq(m.conversationId, id), before ? lt(m.createdAt, new Date(before)) : undefined))
      .orderBy(desc(m.createdAt)).limit(PAGE + 1)
    return {
      items: rows.slice(0, PAGE).reverse().map(r => ({ ...r, hasMedia: !!r.hasMedia })),
      hasMore: rows.length > PAGE
    }
  })
})
