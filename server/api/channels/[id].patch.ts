import { and, eq } from 'drizzle-orm'
import { channelUpdateSchema } from '#shared/schemas/inbox'

export default defineEventHandler(async (event) => {
  const { user } = requireChannelAdmin(event)
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, channelUpdateSchema.parse)
  const db = useDb()
  const [current] = await db.select().from(schema.channels).where(and(eq(schema.channels.id, id), eq(schema.channels.workspaceId, user.workspaceId))).limit(1)
  if (!current) throw createError({ statusCode: 404, statusMessage: 'Kanal tidak ditemukan' })
  const widget = body.allowedOrigins || body.title !== undefined || body.greeting !== undefined
  if (widget && current.type !== 'webchat') throw createError({ statusCode: 422, statusMessage: 'Hanya untuk chat website' })
  const [row] = await db.update(schema.channels).set({
    ...(widget ? { config: { ...current.config, ...(body.allowedOrigins ? { allowedOrigins: body.allowedOrigins } : {}), ...(body.title !== undefined ? { title: body.title } : {}), ...(body.greeting !== undefined ? { greeting: body.greeting } : {}) } } : {}),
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
