import { channelCreateSchema } from '#shared/schemas/inbox'
import { GraphError, testConnection } from '../../services/whatsapp/graph'

// FR-CHAN-01: connect a WhatsApp Cloud API number.
export default defineEventHandler(async (event) => {
  const { user } = requireChannelAdmin(event)
  await enforceRateLimit(event, `channel-create:${user.id}`, 10, 60 * 60)
  const body = await readValidatedBody(event, channelCreateSchema.parse)
  // Proof of ownership before the webhook routes this number's messages here: the token
  // must actually open this phone_number_id at Meta (litar M-2).
  try {
    await testConnection(body.accessToken, useRuntimeConfig().meta.graphVersion, body.phoneNumberId)
  } catch (err) {
    useLogger().warn({ code: err instanceof GraphError ? `${err.status}:${err.code}` : 'error' }, 'channel create: verification failed')
    throw createError({ statusCode: 422, statusMessage: 'Token tidak bisa membuka nomor ini di Meta. Periksa Phone number ID dan token.' })
  }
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
