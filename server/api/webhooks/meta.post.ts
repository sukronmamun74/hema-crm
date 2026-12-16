import { and, eq, inArray } from 'drizzle-orm'
import { parseMetaPayload } from '../../services/meta/payload'
import { QUEUE, getQueue } from '../../services/queues'
import type { InboundJob } from '../../services/queues'

const MAX_BODY = 1024 * 1024
type ChannelType = 'messenger' | 'instagram' | 'lead_ads'

// FR-CHAN-03/06: Messenger, Instagram DM and Lead Ads. Same contract as the WhatsApp webhook:
// verify the signature over the raw body, store each item once, enqueue, answer fast.
export default defineEventHandler(async (event) => {
  const appSecret = useRuntimeConfig().meta.appSecret
  if (!appSecret) throw createError({ statusCode: 503, statusMessage: 'Webhook not configured' })

  const raw = await readLimitedBody(event, MAX_BODY)
  if (!raw.length) throw createError({ statusCode: 400, statusMessage: 'Empty body' })
  if (!validMetaSignature(raw, getHeader(event, 'x-hub-signature-256'), appSecret)) {
    useLogger().warn({ ip: clientIp(event) }, 'meta webhook: bad signature')
    throw createError({ statusCode: 401, statusMessage: 'Invalid signature' })
  }
  let payload: unknown
  try {
    payload = JSON.parse(raw.toString('utf8'))
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' })
  }

  const items = parseMetaPayload(payload)
  if (!items.length) return { ok: true }
  const db = useDb()
  const queue = getQueue(useServices().redis, QUEUE.inbound)
  const cache = new Map<string, typeof schema.channels.$inferSelect | null>()

  // Lead Ads may use a dedicated channel or the Messenger channel of the same page.
  const lookup = async (type: ChannelType, externalId: string) => {
    const key = `${type}:${externalId}`
    if (!cache.has(key)) {
      const types: ChannelType[] = type === 'lead_ads' ? ['lead_ads', 'messenger'] : [type]
      const rows = await db.select().from(schema.channels)
        .where(and(inArray(schema.channels.type, types), eq(schema.channels.externalId, externalId)))
      cache.set(key, rows.find(r => r.type === type) ?? rows[0] ?? null)
    }
    return cache.get(key)!
  }

  for (const { channelType, ...item } of items) {
    const channel = await lookup(channelType, item.phoneNumberId)
    // Workspace comes only from a registered channel, never from the payload (SEC-WH-3).
    if (!channel || channel.status === 'disabled') {
      useLogger().warn({ kind: item.kind, channelType }, 'meta webhook: unknown or disabled channel')
      continue
    }
    const [inserted] = await db.insert(schema.webhookEvents).values({
      provider: channelType, externalId: item.externalId, payload: item, workspaceId: channel.workspaceId, channelId: channel.id
    }).onConflictDoNothing({ target: [schema.webhookEvents.provider, schema.webhookEvents.externalId] })
      .returning({ id: schema.webhookEvents.id })
    let eventId = inserted?.id
    if (!eventId) {
      const [prev] = await db.select({ id: schema.webhookEvents.id, processedAt: schema.webhookEvents.processedAt })
        .from(schema.webhookEvents)
        .where(and(eq(schema.webhookEvents.provider, channelType), eq(schema.webhookEvents.externalId, item.externalId))).limit(1)
      if (!prev || prev.processedAt) continue
      eventId = prev.id
    }
    await queue.add('item', { eventId } satisfies InboundJob, { jobId: eventId, attempts: 5, backoff: { type: 'exponential', delay: 5000 } })
  }
  return { ok: true }
})
