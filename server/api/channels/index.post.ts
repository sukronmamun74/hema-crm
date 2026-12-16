import { channelCreateSchema } from '#shared/schemas/inbox'
import { GraphError, testConnection } from '../../services/whatsapp/graph'
import { testInstagram, testPage } from '../../services/meta/graph'

// FR-CHAN-01/03/06/08: connect WhatsApp, Messenger, Instagram, Lead Ads or the website chat.
export default defineEventHandler(async (event) => {
  const { user } = requireChannelAdmin(event)
  await enforceRateLimit(event, `channel-create:${user.id}`, 10, 60 * 60)
  const body = await readValidatedBody(event, channelCreateSchema.parse)
  const cfg = useRuntimeConfig()

  // Proof of ownership before the webhook routes this account's messages here: the token
  // must actually open this number/page at Meta (litar M-2).
  let pageName: string | null = null
  try {
    if (body.type === 'whatsapp') await testConnection(body.accessToken, cfg.meta.graphVersion, body.phoneNumberId)
    else if (body.type !== 'webchat') {
      pageName = (await testPage(body.accessToken, cfg.meta.graphVersion, body.pageId)).name
      if (body.type === 'instagram') await testInstagram(body.accessToken, cfg.meta.graphVersion, body.pageId, body.igId)
    }
  } catch (err) {
    useLogger().warn({ type: body.type, code: err instanceof GraphError ? `${err.status}:${err.code}` : 'error' }, 'channel create: verification failed')
    throw createError({ statusCode: 422, statusMessage: 'Token tidak bisa membuka akun ini di Meta. Periksa ID dan token.' })
  }

  const enc = (t: string) => encryptString(t, cfg.encryptionKey)
  const values = body.type === 'whatsapp'
    ? { externalId: body.phoneNumberId, config: { wabaId: body.wabaId }, accessTokenEnc: enc(body.accessToken), defaultMode: body.defaultMode }
    : body.type === 'webchat'
      ? { externalId: newWidgetKey(), config: { allowedOrigins: body.allowedOrigins, title: body.title, greeting: body.greeting }, defaultMode: body.defaultMode }
      : {
          externalId: body.type === 'instagram' ? body.igId : body.pageId,
          config: { pageId: body.pageId, pageName: pageName ?? undefined },
          accessTokenEnc: enc(body.accessToken),
          defaultMode: 'defaultMode' in body ? body.defaultMode : 'human' as const
        }
  const [row] = await useDb().insert(schema.channels).values({
    workspaceId: user.workspaceId, type: body.type, name: body.name, ...values
  }).onConflictDoNothing().returning()
  if (!row) throw createError({ statusCode: 409, statusMessage: 'Akun ini sudah terhubung' })
  await audit(event, { action: 'channel.created', targetType: 'channel', targetId: row.id, meta: { type: body.type } })
  return publicChannel(row)
})
