import { eq } from 'drizzle-orm'
import { getObject, isInlineMime } from '../../services/storage'

// SEC-MEDIA-2: media is served only after checking access to the parent conversation.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const msg = await withWorkspace(user.workspaceId, async (tx) => {
    const [m] = await tx.select().from(schema.messages).where(eq(schema.messages.id, id)).limit(1)
    if (!m?.mediaKey) return null
    await loadConversation(tx, user, m.conversationId)
    return m
  })
  if (!msg?.mediaKey || !msg.mediaMime) throw createError({ statusCode: 404, statusMessage: 'Media tidak ditemukan' })
  const data = await getObject(useServices().config.storage, msg.mediaKey)
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Media tidak ditemukan' })
  const inline = isInlineMime(msg.mediaMime)
  setHeaders(event, {
    'content-type': msg.mediaMime,
    'content-length': data.length,
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${(msg.mediaName ?? 'lampiran').replace(/["\\\r\n]/g, '_')}"`,
    'cache-control': 'private, max-age=600',
    'x-content-type-options': 'nosniff',
    'content-security-policy': 'default-src \'none\'; sandbox'
  })
  return data
})
