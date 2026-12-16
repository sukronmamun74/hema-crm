// DEV-ONLY WhatsApp simulator (SEC-DEV-1). Registered via `$development` in nuxt.config, so it
// is not part of production builds. It signs a Meta-shaped payload with the app secret and posts
// it to the real webhook, exercising exactly the same pipeline as Meta would.
import { createHmac, randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

const SIM_PHONE_NUMBER_ID = '100000000000001'

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('setup') }).strict(),
  z.object({
    action: z.literal('inbound'),
    phone: z.string().regex(/^\+?\d{9,15}$/),
    name: z.string().trim().min(1).max(60),
    text: z.string().trim().min(1).max(1000),
    minutesAgo: z.number().int().min(0).max(60 * 24 * 30).default(0),
    referral: z.object({ headline: z.string().max(120), source_id: z.string().max(40) }).optional()
  }).strict()
])

export default defineEventHandler(async (event) => {
  if (process.env.NODE_ENV === 'production') throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const { user } = requirePermission(event, 'channels:manage')
  if (user.role !== 'owner') throw createError({ statusCode: 403, statusMessage: 'Owner only' })
  const body = await readValidatedBody(event, bodySchema.parse)
  const db = useDb()

  let [channel] = await db.select().from(schema.channels)
    .where(and(eq(schema.channels.type, 'whatsapp'), eq(schema.channels.externalId, SIM_PHONE_NUMBER_ID))).limit(1)
  if (!channel) {
    ;[channel] = await db.insert(schema.channels).values({
      workspaceId: user.workspaceId, type: 'whatsapp', name: 'WhatsApp Simulator (dev)', externalId: SIM_PHONE_NUMBER_ID,
      config: { simulated: true, displayPhone: '+62 811-0000-0000', wabaId: '200000000000002' }, defaultMode: 'assist'
    }).returning()
  }
  if (body.action === 'setup') return { channelId: channel!.id }

  const appSecret = useRuntimeConfig().meta.appSecret
  if (!appSecret) throw createError({ statusCode: 500, statusMessage: 'Set NUXT_META_APP_SECRET in .env' })
  const from = body.phone.replace(/^\+/, '')
  const ts = Math.floor(Date.now() / 1000) - body.minutesAgo * 60
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{
      id: '200000000000002',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '628110000000', phone_number_id: SIM_PHONE_NUMBER_ID },
          contacts: [{ profile: { name: body.name }, wa_id: from }],
          messages: [{
            from, id: `wamid.SIMIN.${randomBytes(12).toString('hex')}`, timestamp: String(ts), type: 'text', text: { body: body.text },
            ...(body.referral ? { referral: { ...body.referral, source_type: 'ad', source_url: 'https://fb.me/demo', ctwa_clid: 'demo' } } : {})
          }]
        }
      }]
    }]
  }
  const raw = JSON.stringify(payload)
  const signature = 'sha256=' + createHmac('sha256', appSecret).update(raw).digest('hex')
  await $fetch('/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature } })
  return { ok: true }
})
