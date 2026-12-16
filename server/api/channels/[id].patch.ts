import { and, eq } from 'drizzle-orm'
import { channelUpdateSchema } from '#shared/schemas/inbox'

export default defineEventHandler(async (event) => {
  const { user } = requireChannelAdmin(event)
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, channelUpdateSchema.parse)
  const [row] = await useDb().update(schema.channels).set({
    ...(body.name ? { name: body.name } : {}),
    ...(body.defaultMode ? { defaultMode: body.defaultMode } : {}),
    ...(body.status ? { status: body.status } : {}),
    ...(body.accessToken ? { accessTokenEnc: encryptString(body.accessToken, useRuntimeConfig().encryptionKey), lastError: null } : {}),
    updatedAt: new Date()
  }).where(and(eq(schema.channels.id, id), eq(schema.channels.workspaceId, user.workspaceId))).returning()
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Kanal tidak ditemukan' })
  // Field names only; never the token itself.
  await audit(event, { action: 'channel.updated', targetType: 'channel', targetId: id, meta: { fields: Object.keys(body) } })
  return publicChannel(row)
})
