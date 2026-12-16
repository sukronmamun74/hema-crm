import { randomUUID } from 'node:crypto'
import { and, desc, eq, gt, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { AiJob } from './queues'
import { enqueueAi } from './ai/jobs'
import { decryptString } from '../utils/crypto'
import type { AppTx, ServiceCtx } from './context'
import { inWorkspace } from './context'
import { publish } from './events'
import type { DomainEvent } from './events'
import { cancelContactFollowups, enqueueFollowups } from './followup'
import type { ScheduledTask } from './followup'
import { ensureLead } from './leads'
import { applyStatus } from './outbound'
import { normalizePhone } from './phone'
import { putObject, sniffMime } from './storage'
import { GraphError, downloadMedia } from './whatsapp/graph'
import type { InboundMessageItem, StatusItem, WebhookItem } from './whatsapp/payload'
import { isOptOutMessage } from './window'

/** Find or reopen the conversation for a contact on a channel (FR-INBOX-11). */
async function openConversation(tx: AppTx, ws: string, contactId: string, channel: typeof schema.channels.$inferSelect) {
  const [latest] = await tx.select().from(schema.conversations)
    .where(and(eq(schema.conversations.contactId, contactId), eq(schema.conversations.channel, channel.type)))
    .orderBy(desc(schema.conversations.createdAt)).limit(1)
  if (latest?.status === 'open') return { conv: latest, reopened: false }
  if (latest) {
    const [conv] = await tx.update(schema.conversations).set({ status: 'open', updatedAt: new Date() })
      .where(eq(schema.conversations.id, latest.id)).returning()
    return { conv: conv!, reopened: true }
  }
  const [created] = await tx.insert(schema.conversations).values({
    workspaceId: ws, contactId, channel: channel.type, channelId: channel.id, mode: channel.defaultMode, status: 'open'
  }).onConflictDoNothing().returning()
  if (created) return { conv: created, reopened: false }
  const [existing] = await tx.select().from(schema.conversations).where(and(
    eq(schema.conversations.contactId, contactId), eq(schema.conversations.channel, channel.type), eq(schema.conversations.status, 'open')
  )).limit(1)
  return { conv: existing!, reopened: false }
}

async function fetchMedia(ctx: ServiceCtx, channel: typeof schema.channels.$inferSelect, item: InboundMessageItem) {
  if (!item.media) return null
  if (channel.config.simulated) return null // simulator sends no real media
  try {
    if (!channel.accessTokenEnc) throw new GraphError(401, 'no_token', false)
    const token = decryptString(channel.accessTokenEnc, ctx.config.encryptionKey)
    const { data, declaredMime } = await downloadMedia(token, ctx.config.graphVersion, item.media.id)
    const mime = sniffMime(data, declaredMime ?? item.media.mime)
    if (!mime) return { error: 'media_type_not_allowed' as const }
    const key = randomUUID()
    await putObject(ctx.config.storage, key, data, mime)
    return { key, mime, size: data.length, name: item.media.filename?.replace(/[^\w.\- ]/g, '_').slice(0, 120) ?? null }
  } catch (err) {
    ctx.log.warn({ err: err instanceof Error ? err.message : 'unknown', wamid: item.wamid }, 'media download failed')
    if (err instanceof GraphError && err.retryable) throw err
    return { error: 'media_download_failed' as const }
  }
}

async function handleMessage(ctx: ServiceCtx, ws: string, channel: typeof schema.channels.$inferSelect, item: InboundMessageItem) {
  const phone = normalizePhone(item.from)
  if (!phone) {
    ctx.log.warn({ wamid: item.wamid }, 'inbound message with invalid phone dropped')
    return { events: [] as DomainEvent[], tasks: [] as ScheduledTask[], ai: [] as AiJob[] }
  }
  // Download before the transaction: network I/O must not hold a DB transaction open.
  const media = await fetchMedia(ctx, channel, item)
  const at = new Date(item.timestamp * 1000)

  return inWorkspace(ctx.db, ws, async (tx) => {
    const events: DomainEvent[] = []
    const [contact] = await tx.insert(schema.contacts).values({ workspaceId: ws, phoneE164: phone, name: item.profileName })
      .onConflictDoUpdate({
        target: [schema.contacts.workspaceId, schema.contacts.phoneE164],
        set: { name: sql`coalesce(${schema.contacts.name}, excluded.name)`, updatedAt: new Date() }
      }).returning()
    const { conv } = await openConversation(tx, ws, contact!.id, channel)

    const [msg] = await tx.insert(schema.messages).values({
      workspaceId: ws,
      conversationId: conv.id,
      direction: 'in',
      senderType: 'contact',
      body: item.text,
      providerMessageId: item.wamid,
      status: 'received',
      statusAt: { received: at.toISOString() },
      createdAt: at,
      ...(media && 'key' in media ? { mediaKey: media.key, mediaMime: media.mime, mediaSize: media.size, mediaName: media.name } : {}),
      ...(media && 'error' in media ? { error: media.error } : {}),
      ...(item.media && !media ? { error: 'media_not_available' } : {})
    }).onConflictDoNothing({ target: [schema.messages.workspaceId, schema.messages.providerMessageId] }).returning()
    if (!msg) return { events, tasks: [] as ScheduledTask[], ai: [] as AiJob[] } // duplicate delivery (SEC-WH-3)

    // Use the later of stored/new timestamps (Meta can deliver out of order).
    await tx.update(schema.conversations).set({
      lastMessageAt: sql`greatest(${schema.conversations.lastMessageAt}, ${at.toISOString()}::timestamptz)`,
      lastInboundAt: sql`greatest(${schema.conversations.lastInboundAt}, ${at.toISOString()}::timestamptz)`,
      unreadCount: sql`${schema.conversations.unreadCount} + 1`,
      updatedAt: new Date()
    }).where(eq(schema.conversations.id, conv.id))
    await tx.insert(schema.activities).values({
      workspaceId: ws, actorType: 'contact', actorId: contact!.id, verb: 'message.received', objectType: 'conversation', objectId: conv.id,
      meta: { channel: channel.type, type: item.type }
    })
    // A reply closes the loop for follow-ups already sent (FR-FUP-07).
    await tx.update(schema.followupTasks).set({ status: 'replied', repliedAt: at }).where(and(
      eq(schema.followupTasks.contactId, contact!.id), eq(schema.followupTasks.status, 'sent'),
      gt(schema.followupTasks.sentAt, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000))
    ))

    if (isOptOutMessage(item.text) && !contact!.optOutAt) {
      await tx.update(schema.contacts).set({ optOutAt: at }).where(eq(schema.contacts.id, contact!.id))
      await cancelContactFollowups(ctx, tx, contact!.id, 'opt_out')
      await tx.insert(schema.activities).values({ workspaceId: ws, actorType: 'contact', actorId: contact!.id, verb: 'contact.opted_out', objectType: 'contact', objectId: contact!.id })
    }

    let tasks: ScheduledTask[] = []
    const ai: AiJob[] = []
    if (!contact!.optOutAt && !isOptOutMessage(item.text)) {
      // Assist mode: prepare a draft for the CS (FR-INBOX-09). Debounced per conversation.
      if (conv.mode === 'assist' && conv.status === 'open' && item.text) ai.push({ kind: 'draft', workspaceId: ws, conversationId: conv.id })
      const res = await ensureLead(tx, {
        workspaceId: ws,
        contactId: contact!.id,
        title: item.referral?.headline ?? null,
        source: { channel: channel.type, referral: item.referral }
      })
      tasks = res.tasks
      if (res.created) {
        events.push({ type: 'lead.updated', workspaceId: ws, leadId: res.lead!.id })
        ai.push({ kind: 'intake', workspaceId: ws, leadId: res.lead!.id })
      }
    }
    events.push({ type: 'message.created', workspaceId: ws, conversationId: conv.id, assigneeId: conv.assigneeId, messageId: msg.id })
    return { events, tasks, ai }
  })
}

async function handleStatus(ctx: ServiceCtx, ws: string, item: StatusItem) {
  return inWorkspace(ctx.db, ws, async (tx) => {
    const [row] = await tx.select({ m: schema.messages, c: schema.conversations })
      .from(schema.messages)
      .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
      .where(eq(schema.messages.providerMessageId, item.wamid)).limit(1)
    if (!row) return [] as DomainEvent[]
    const changed = await applyStatus(tx, row.m.id, row.m.status, item.status, new Date(item.timestamp * 1000), item.errorCode ? `meta_${item.errorCode}` : null)
    return changed ? [{ type: 'message.status', workspaceId: ws, conversationId: row.c.id, assigneeId: row.c.assigneeId, messageId: row.m.id } satisfies DomainEvent] : []
  })
}

/** BullMQ inbound handler: processes one stored webhook item (FR-CHAN-03, FR-LEAD-01). */
export async function processInboundEvent(ctx: ServiceCtx, eventId: string) {
  const [ev] = await ctx.db.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, eventId)).limit(1)
  if (!ev || ev.processedAt || !ev.workspaceId || !ev.channelId) return
  const [channel] = await ctx.db.select().from(schema.channels).where(eq(schema.channels.id, ev.channelId)).limit(1)
  if (!channel || channel.workspaceId !== ev.workspaceId) return
  const item = ev.payload as WebhookItem
  try {
    const result = item.kind === 'message'
      ? await handleMessage(ctx, ev.workspaceId, channel, item)
      : { events: await handleStatus(ctx, ev.workspaceId, item), tasks: [], ai: [] }
    await ctx.db.update(schema.webhookEvents).set({ processedAt: new Date(), error: null }).where(eq(schema.webhookEvents.id, ev.id))
    if (result.tasks.length) await enqueueFollowups(ctx, ev.workspaceId, result.tasks)
    for (const e of result.events) await publish(ctx.redis, e)
    if (ctx.config.ai.apiKey) {
      for (const j of result.ai) {
        // AI is best effort: a queue error must not fail the already-stored message.
        const queued = await enqueueAi(ctx, j).catch((err: Error) => {
          ctx.log.warn({ err: err.message, kind: j.kind }, 'ai enqueue failed')
          return false
        })
        if (!queued) ctx.log.info({ kind: j.kind }, 'ai job skipped (quota or error)')
      }
    }
  } catch (err) {
    await ctx.db.update(schema.webhookEvents).set({ error: err instanceof Error ? err.message.slice(0, 200) : 'error' }).where(eq(schema.webhookEvents.id, ev.id))
    throw err
  }
}
