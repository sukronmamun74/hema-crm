import { and, eq } from 'drizzle-orm'
import { parseWhatsAppPayload } from '../../services/whatsapp/payload'
import { QUEUE, getQueue } from '../../services/queues'
import type { InboundJob } from '../../services/queues'

const MAX_BODY = 1024 * 1024

// FR-CHAN-03/04: verify, store each item once, enqueue, answer fast.
export default defineEventHandler(async (event) => {
  const appSecret = useRuntimeConfig().meta.appSecret
  if (!appSecret) throw createError({ statusCode: 503, statusMessage: 'Webhook not configured' })

  const raw = await readLimitedBody(event, MAX_BODY)
  if (!raw.length) throw createError({ statusCode: 400, statusMessage: 'Empty body' })
  if (!validMetaSignature(raw, getHeader(event, 'x-hub-signature-256'), appSecret)) {
    useLogger().warn({ ip: clientIp(event) }, 'whatsapp webhook: bad signature')
    throw createError({ statusCode: 401, statusMessage: 'Invalid signature' })
  }

  let payload: unknown
  try {
    payload = JSON.parse(raw.toString('utf8'))
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' })
  }

  const items = parseWhatsAppPayload(payload)
  if (!items.length) return { ok: true }
  const db = useDb()
  const queue = getQueue(useServices().redis, QUEUE.inbound)
  const channelCache = new Map<string, typeof schema.channels.$inferSelect | null>()

  for (const item of items) {
    let channel = channelCache.get(item.phoneNumberId)
    if (channel === undefined) {
      ;[channel = null] = await db.select().from(schema.channels)
        .where(and(eq(schema.channels.type, 'whatsapp'), eq(schema.channels.externalId, item.phoneNumberId))).limit(1)
      channelCache.set(item.phoneNumberId, channel)
    }
    // Workspace comes only from a registered channel, never from the payload (SEC-WH-3).
    if (!channel || channel.status === 'disabled') {
      useLogger().warn({ kind: item.kind }, 'whatsapp webhook: unknown or disabled phone_number_id')
      continue
    }
    const [inserted] = await db.insert(schema.webhookEvents).values({
      provider: 'whatsapp', externalId: item.externalId, payload: item, workspaceId: channel.workspaceId, channelId: channel.id
    }).onConflictDoNothing({ target: [schema.webhookEvents.provider, schema.webhookEvents.externalId] })
      .returning({ id: schema.webhookEvents.id })
    let eventId = inserted?.id
    if (!eventId) {
      // Duplicate: re-enqueue only if a previous attempt never finished (e.g. queue was down).
      const [prev] = await db.select({ id: schema.webhookEvents.id, processedAt: schema.webhookEvents.processedAt })
        .from(schema.webhookEvents)
        .where(and(eq(schema.webhookEvents.provider, 'whatsapp'), eq(schema.webhookEvents.externalId, item.externalId))).limit(1)
      if (!prev || prev.processedAt) continue
      eventId = prev.id
    }
    await queue.add('item', { eventId } satisfies InboundJob, { jobId: eventId, attempts: 5, backoff: { type: 'exponential', delay: 5000 } })
  }
  return { ok: true }
})
