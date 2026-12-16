import { channelCreateSchema } from '#shared/schemas/inbox'

// FR-CHAN-01: connect a WhatsApp Cloud API number.
export default defineEventHandler(async (event) => {
  const { user } = requireChannelAdmin(event)
  await enforceRateLimit(event, `channel-create:${user.id}`, 10, 60 * 60)
  const body = await readValidatedBody(event, channelCreateSchema.parse)
  const [row] = await useDb().insert(schema.channels).values({
    workspaceId: user.workspaceId,
    type: 'whatsapp',
    name: body.name,
    externalId: body.phoneNumberId,
    config: { wabaId: body.wabaId },
    accessTokenEnc: encryptString(body.accessToken, useRuntimeConfig().encryptionKey),
    defaultMode: body.defaultMode
  }).onConflictDoNothing().returning()
  if (!row) throw createError({ statusCode: 409, statusMessage: 'Nomor ini sudah terhubung' })
  await audit(event, { action: 'channel.created', targetType: 'channel', targetId: row.id, meta: { type: 'whatsapp' } })
  return publicChannel(row)
})
