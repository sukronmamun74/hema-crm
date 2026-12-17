import { randomUUID } from 'node:crypto'
import { and, desc, eq, gt, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { AiJob } from './queues'
import { enqueueAi } from './ai/jobs'
import { queuePush } from './push'
import type { PushJob } from './push'
import { isBusinessOpen } from './hours'
import { decryptString } from '../utils/crypto'
import type { AppTx, ServiceCtx } from './context'
import { inWorkspace } from './context'
import { publish } from './events'
import type { DomainEvent } from './events'
import { cancelContactFollowups, enqueueFollowups } from './followup'
import type { ScheduledTask } from './followup'
import { adsFromReferral, ensureLead } from './leads'
import { applyStatus, createOutboundMessage, enqueueOutbound } from './outbound'
import { normalizePhone } from './phone'
import { putObject, sniffMime } from './storage'
import { GraphError, downloadMedia } from './whatsapp/graph'
import type { InboundMessageItem, LeadgenItem, StatusItem, WebhookItem } from './whatsapp/payload'
import { downloadAttachment, fetchLead, fetchSenderName } from './meta/graph'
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

type Channel = typeof schema.channels.$inferSelect
type IngestResult = { events: DomainEvent[], tasks: ScheduledTask[], ai: AiJob[], outbound?: string[], push?: PushJob[] }
const EMPTY = (): IngestResult => ({ events: [], tasks: [], ai: [] })

function channelToken(ctx: ServiceCtx, channel: Channel) {
  if (!channel.accessTokenEnc) throw new GraphError(401, 'no_token', false)
  return decryptString(channel.accessTokenEnc, ctx.config.encryptionKey)
}

async function fetchMedia(ctx: ServiceCtx, channel: Channel, item: InboundMessageItem) {
  if (!item.media && !item.mediaUrl) return null
  if (channel.config.simulated) return null // simulator sends no real media
  try {
    let data: Buffer
    let declared: string | null = null
    if (item.mediaUrl) {
      data = await downloadAttachment(item.mediaUrl.url)
    } else {
      const r = await downloadMedia(channelToken(ctx, channel), ctx.config.graphVersion, item.media!.id)
      data = r.data
      declared = r.declaredMime ?? item.media!.mime
    }
    const mime = sniffMime(data, declared)
    if (!mime) return { error: 'media_type_not_allowed' as const }
    const key = randomUUID()
    await putObject(ctx.config.storage, key, data, mime)
    return { key, mime, size: data.length, name: item.media?.filename?.replace(/[^\w.\- ]/g, '_').slice(0, 120) ?? null }
  } catch (err) {
    ctx.log.warn({ err: err instanceof Error ? err.message : 'unknown', wamid: item.wamid }, 'media download failed')
    if (err instanceof GraphError && err.retryable) throw err
    return { error: 'media_download_failed' as const }
  }
}

const IDENTITY_COLUMN = {
  phone: schema.contacts.phoneE164,
  ig: schema.contacts.igId,
  psid: schema.contacts.psid,
  visitor: schema.contacts.visitorId
} as const
const IDENTITY_FIELD = { phone: 'phoneE164', ig: 'igId', psid: 'psid', visitor: 'visitorId' } as const

/** Contact identity: the phone on WhatsApp, the scoped user id on Messenger/Instagram, the visitor id on webchat. */
function identityOf(item: InboundMessageItem) {
  if (item.identity) return { kind: item.identity.kind, value: item.identity.value }
  const phone = normalizePhone(item.from)
  return phone ? { kind: 'phone' as const, value: phone } : null
}

async function senderName(ctx: ServiceCtx, ws: string, channel: Channel, id: { kind: keyof typeof IDENTITY_COLUMN, value: string }) {
  if ((id.kind !== 'psid' && id.kind !== 'ig') || channel.config.simulated) return null
  const existing = await inWorkspace(ctx.db, ws, tx => tx.select({ name: schema.contacts.name }).from(schema.contacts)
    .where(eq(IDENTITY_COLUMN[id.kind], id.value)).limit(1))
  if (existing[0]?.name) return null
  try {
    return await fetchSenderName(channelToken(ctx, channel), ctx.config.graphVersion, id.value, id.kind)
  } catch {
    return null // privacy settings or missing permission; the CS can fill the name in
  }
}

/** Store one inbound message: contact, conversation, message, opt-out, auto-lead (FR-LEAD-01). */
export async function ingestMessage(ctx: ServiceCtx, ws: string, channel: Channel, item: InboundMessageItem): Promise<IngestResult> {
  const identity = identityOf(item)
  if (!identity) {
    ctx.log.warn({ wamid: item.wamid }, 'inbound message with invalid sender dropped')
    return EMPTY()
  }
  // Network I/O before the transaction: it must not hold a DB transaction open.
  const media = await fetchMedia(ctx, channel, item)
  const profileName = item.profileName ?? await senderName(ctx, ws, channel, identity)
  const at = new Date(item.timestamp * 1000)

  return inWorkspace(ctx.db, ws, async (tx) => {
    const events: DomainEvent[] = []
    const column = IDENTITY_COLUMN[identity.kind]
    const [contact] = await tx.insert(schema.contacts).values({ workspaceId: ws, [IDENTITY_FIELD[identity.kind]]: identity.value, name: profileName })
      .onConflictDoUpdate({
        target: [schema.contacts.workspaceId, column],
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
    if (!msg) return { events, tasks: [], ai: [] } // duplicate delivery (SEC-WH-3)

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
      // Assist mode: a draft for the CS (FR-INBOX-09); AI mode: an automatic reply (FR-AI-04).
      // Debounced per conversation, so a burst of messages gets one answer.
      if ((conv.mode === 'assist' || conv.mode === 'ai') && conv.status === 'open' && item.text) ai.push({ kind: 'draft', workspaceId: ws, conversationId: conv.id, channelType: channel.type })
      const res = await ensureLead(tx, {
        workspaceId: ws,
        contactId: contact!.id,
        title: item.referral?.headline ?? null,
        source: { channel: channel.type, referral: item.referral, ads: adsFromReferral(item.referral) }
      })
      tasks = res.tasks
      if (res.created) {
        events.push({ type: 'lead.updated', workspaceId: ws, leadId: res.lead!.id })
        ai.push({ kind: 'intake', workspaceId: ws, leadId: res.lead!.id })
      }
    }
    events.push({ type: 'message.created', workspaceId: ws, conversationId: conv.id, assigneeId: conv.assigneeId, messageId: msg.id })

    // FR-SET-02: outside business hours, one polite notice per conversation per 12 hours,
    // unless the AI is answering this conversation itself.
    const outbound: string[] = []
    const aiAnswers = conv.mode === 'ai' && !!ctx.config.ai.apiKey
    if (!contact!.optOutAt && !isOptOutMessage(item.text) && !aiAnswers && conv.status === 'open') {
      const [wsRow] = await tx.select({ settings: schema.workspaces.settings, timezone: schema.workspaces.timezone }).from(schema.workspaces).where(eq(schema.workspaces.id, ws)).limit(1)
      const ooh = wsRow?.settings.outOfHoursReply
      if (ooh?.enabled && ooh.text && !isBusinessOpen(wsRow!.settings, new Date(), wsRow!.timezone)
        && await ctx.redis.set(`ooh:${conv.id}`, '1', 'EX', 12 * 3600, 'NX')) {
        const notice = await createOutboundMessage(tx, { workspaceId: ws, conversationId: conv.id, senderType: 'system', body: ooh.text })
        outbound.push(notice.id)
        events.push({ type: 'message.created', workspaceId: ws, conversationId: conv.id, assigneeId: conv.assigneeId, messageId: notice.id })
      }
    }
    // A person has to answer: notify them (the AI answers its own conversations).
    const push: PushJob[] = !aiAnswers && conv.status === 'open' && !isOptOutMessage(item.text) ? [{ workspaceId: ws, kind: 'inbound', conversationId: conv.id }] : []
    return { events, tasks, ai, outbound, push }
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

const LEAD_FIELD_LABELS: Record<string, string> = { full_name: 'nama', phone_number: 'nomor', email: 'email', city: 'kota' }

/** Lead Ads (FR-CHAN-06): fetch the submission, upsert the contact, create an attributed lead. */
async function handleLeadgen(ctx: ServiceCtx, ws: string, channel: Channel, item: LeadgenItem): Promise<IngestResult> {
  if (channel.config.simulated) return EMPTY()
  const lead = await fetchLead(channelToken(ctx, channel), ctx.config.graphVersion, item.leadgenId)
  const f = lead.fields
  const name = (f.full_name || [f.first_name, f.last_name].filter(Boolean).join(' ') || null)?.slice(0, 120) ?? null
  const phone = normalizePhone(f.phone_number ?? f.phone ?? null)
  const email = f.email && /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(f.email) ? f.email.toLowerCase() : null
  if (!phone && !email) {
    ctx.log.warn({ leadgenId: item.leadgenId }, 'lead ads submission without phone or email dropped')
    return EMPTY()
  }
  const answers = Object.fromEntries(Object.entries(f).filter(([k]) => !['full_name', 'first_name', 'last_name', 'phone_number', 'phone', 'email'].includes(k)))

  return inWorkspace(ctx.db, ws, async (tx) => {
    // Existing contacts are never modified by an external form (same rule as the web form).
    let [contact] = phone
      ? await tx.select().from(schema.contacts).where(eq(schema.contacts.phoneE164, phone)).limit(1)
      : await tx.select().from(schema.contacts).where(eq(schema.contacts.email, email!)).limit(1)
    if (!contact) {
      ;[contact] = await tx.insert(schema.contacts).values({ workspaceId: ws, phoneE164: phone, email, name, optInAt: new Date() })
        .onConflictDoNothing().returning()
      if (!contact) [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.phoneE164, phone!)).limit(1)
    }
    const ads = { campaignId: lead.campaignId, campaignName: lead.campaignName, adsetId: lead.adsetId, adId: lead.adId ?? item.adId, adName: lead.adName, formId: lead.formId ?? item.formId }
    const res = await ensureLead(tx, {
      workspaceId: ws,
      contactId: contact!.id,
      title: lead.campaignName ? `Lead Ads: ${lead.campaignName}`.slice(0, 160) : 'Lead Ads',
      source: { channel: 'lead_ads', ads }
    })
    await tx.insert(schema.activities).values({
      workspaceId: ws, actorType: 'contact', actorId: contact!.id, verb: 'lead.form_submitted', objectType: 'lead', objectId: res.lead?.id ?? contact!.id,
      meta: { form: 'lead_ads', formId: ads.formId, answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [LEAD_FIELD_LABELS[k] ?? k, v])) }
    })
    const events: DomainEvent[] = res.lead ? [{ type: 'lead.updated', workspaceId: ws, leadId: res.lead.id }] : []
    return { events, tasks: res.tasks, ai: res.created ? [{ kind: 'intake', workspaceId: ws, leadId: res.lead!.id }] : [] }
  })
}

/** After commit: queue follow-ups, publish realtime events, queue AI (best effort). */
export async function finishIngest(ctx: ServiceCtx, ws: string, result: IngestResult) {
  if (result.tasks.length) await enqueueFollowups(ctx, ws, result.tasks)
  for (const id of result.outbound ?? []) await enqueueOutbound(ctx, ws, id)
  for (const e of result.events) await publish(ctx.redis, e)
  // Push is best effort, like realtime events.
  for (const p of result.push ?? []) await queuePush(ctx, p).catch(() => {})
  if (!ctx.config.ai.apiKey) return
  for (const j of result.ai) {
    // AI is best effort: a queue error must not fail the already-stored message.
    const queued = await enqueueAi(ctx, j).catch((err: Error) => {
      ctx.log.warn({ err: err.message, kind: j.kind }, 'ai enqueue failed')
      return false
    })
    if (!queued) ctx.log.info({ kind: j.kind }, 'ai job skipped (quota or error)')
  }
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
      ? await ingestMessage(ctx, ev.workspaceId, channel, item)
      : item.kind === 'leadgen'
        ? await handleLeadgen(ctx, ev.workspaceId, channel, item)
        : { events: await handleStatus(ctx, ev.workspaceId, item), tasks: [], ai: [] }
    await ctx.db.update(schema.webhookEvents).set({ processedAt: new Date(), error: null }).where(eq(schema.webhookEvents.id, ev.id))
    await finishIngest(ctx, ev.workspaceId, result)
  } catch (err) {
    await ctx.db.update(schema.webhookEvents).set({ error: err instanceof Error ? err.message.slice(0, 200) : 'error' }).where(eq(schema.webhookEvents.id, ev.id))
    throw err
  }
}
