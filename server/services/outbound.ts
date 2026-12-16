import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { decryptString } from '../utils/crypto'
import type { AppTx, ServiceCtx } from './context'
import { inWorkspace } from './context'
import { publish } from './events'
import { OUTBOUND_ATTEMPTS, QUEUE, getQueue } from './queues'
import type { OutboundJob, SimStatusJob } from './queues'
import { waId } from './phone'
import { GraphError, sendTemplate, sendText } from './whatsapp/graph'
import { sendPageText } from './meta/graph'
import { isWindowOpen } from './window'

export const MAX_TEXT = 4096

interface NewOutbound {
  workspaceId: string
  conversationId: string
  senderType: 'user' | 'ai' | 'system'
  senderUserId?: string | null
  body: string
  template?: { name: string, language: string, params: string[] }
}

/** Insert a queued outbound message (never an internal note — those are not sent, SEC-INBOX-10). */
export async function createOutboundMessage(tx: AppTx, m: NewOutbound) {
  const now = new Date()
  const [msg] = await tx.insert(schema.messages).values({
    workspaceId: m.workspaceId,
    conversationId: m.conversationId,
    direction: 'out',
    senderType: m.senderType,
    senderUserId: m.senderUserId ?? null,
    isInternalNote: false,
    body: m.body.slice(0, MAX_TEXT),
    templateName: m.template ? `${m.template.name}:${m.template.language}` : null,
    templateParams: m.template?.params ?? null,
    status: 'queued',
    statusAt: { queued: now.toISOString() }
  }).returning()
  await tx.update(schema.conversations).set({ lastMessageAt: now, updatedAt: now }).where(eq(schema.conversations.id, m.conversationId))
  return msg!
}

export async function enqueueOutbound(ctx: Pick<ServiceCtx, 'redis'>, workspaceId: string, messageId: string) {
  await getQueue(ctx.redis, QUEUE.outbound).add('send', { messageId, workspaceId } satisfies OutboundJob, {
    jobId: messageId,
    attempts: OUTBOUND_ATTEMPTS,
    backoff: { type: 'exponential', delay: 60_000 }
  })
}

const ORDER: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 }

/** Apply a provider status without ever moving backwards (SEC-INBOX-4, FR-CHAN-05). */
export async function applyStatus(tx: AppTx, messageId: string, current: string, next: 'sent' | 'delivered' | 'read' | 'failed', at: Date, error?: string | null) {
  if (next === 'failed' ? current === 'read' : (ORDER[next] ?? 0) <= (ORDER[current] ?? -1)) return false
  await tx.update(schema.messages).set({
    status: next,
    statusAt: sql`${schema.messages.statusAt} || ${JSON.stringify({ [next]: at.toISOString() })}::jsonb`,
    ...(next === 'failed' ? { error: error ?? 'failed' } : {})
  }).where(eq(schema.messages.id, messageId))
  return true
}

type Outcome
  = | { kind: 'sent', conversationId: string, assigneeId: string | null, simulated: boolean }
    | { kind: 'failed', conversationId: string, assigneeId: string | null }
    | { kind: 'skip' }

/** BullMQ outbound handler. Throws GraphError for retryable failures (429/5xx only). */
export async function deliverOutbound(ctx: ServiceCtx, job: OutboundJob, isLastAttempt: boolean): Promise<Outcome> {
  const outcome = await inWorkspace(ctx.db, job.workspaceId, async (tx): Promise<Outcome> => {
    const [row] = await tx.select({ m: schema.messages, c: schema.conversations, k: schema.contacts })
      .from(schema.messages)
      .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
      .innerJoin(schema.contacts, eq(schema.contacts.id, schema.conversations.contactId))
      .where(eq(schema.messages.id, job.messageId)).limit(1)
    if (!row || row.m.status !== 'queued' || row.m.direction !== 'out') return { kind: 'skip' }
    const { m, c, k } = row
    const fail = async (code: string): Promise<Outcome> => {
      await applyStatus(tx, m.id, m.status, 'failed', new Date(), code)
      return { kind: 'failed', conversationId: c.id, assigneeId: c.assigneeId }
    }
    // Defence in depth: notes must never reach a provider.
    if (m.isInternalNote) return fail('internal_note')
    // Re-checked at send time, not only when queued (SEC-CONT-5, SEC-INBOX-5).
    if (k.optOutAt) return fail('opt_out')
    // Website chat has no provider window; WhatsApp/Messenger/Instagram allow free text for 24 h.
    if (c.channel !== 'webchat' && !m.templateName && !isWindowOpen(c.lastInboundAt)) return fail('window_closed')
    if (!c.channelId) return fail('no_channel')
    const [ch] = await tx.select().from(schema.channels).where(eq(schema.channels.id, c.channelId)).limit(1)
    if (!ch || ch.workspaceId !== job.workspaceId || ch.status !== 'active') return fail('channel_inactive')

    let wamid: string
    const simulated = !!ch.config.simulated
    if (simulated) {
      if (ctx.config.production) return fail('simulated_channel_in_production')
      wamid = `wamid.SIM.${randomUUID()}`
    } else if (ch.type === 'webchat') {
      // Delivered by the visitor's widget polling our API; nothing leaves the server.
      wamid = `webchat.${randomUUID()}`
    } else {
      if (!ch.accessTokenEnc) return fail('no_token')
      const token = decryptString(ch.accessTokenEnc, ctx.config.encryptionKey)
      try {
        if (ch.type === 'messenger' || ch.type === 'instagram') {
          const recipient = ch.type === 'messenger' ? k.psid : k.igId
          if (!recipient || !ch.config.pageId) return fail('no_recipient')
          if (m.templateName) return fail('template_not_supported')
          wamid = await sendPageText(token, ctx.config.graphVersion, ch.config.pageId, recipient, m.body ?? '')
        } else if (!k.phoneE164) {
          return fail('no_phone')
        } else if (m.templateName) {
          const [name, language] = m.templateName.split(':')
          wamid = await sendTemplate(token, ctx.config.graphVersion, ch.externalId, waId(k.phoneE164), name!, language ?? 'id', m.templateParams ?? [])
        } else {
          wamid = await sendText(token, ctx.config.graphVersion, ch.externalId, waId(k.phoneE164), m.body ?? '')
        }
      } catch (err) {
        if (err instanceof GraphError) {
          ctx.log.warn({ status: err.status, code: err.code, messageId: m.id, channel: ch.type }, 'send failed')
          if (err.retryable && !isLastAttempt) throw err
          return fail(`graph_${err.code}`)
        }
        throw err
      }
    }
    await tx.update(schema.messages).set({
      providerMessageId: wamid,
      status: 'sent',
      statusAt: sql`${schema.messages.statusAt} || ${JSON.stringify({ sent: new Date().toISOString() })}::jsonb`
    }).where(eq(schema.messages.id, m.id))
    return { kind: 'sent', conversationId: c.id, assigneeId: c.assigneeId, simulated }
  })

  if (outcome.kind !== 'skip') {
    await publish(ctx.redis, { type: 'message.status', workspaceId: job.workspaceId, conversationId: outcome.conversationId, assigneeId: outcome.assigneeId, messageId: job.messageId })
  }
  if (outcome.kind === 'sent' && outcome.simulated) {
    // Dev simulator only: pretend the customer's phone received and read the message.
    const q = getQueue(ctx.redis, QUEUE.outbound)
    await q.add('sim-status', { messageId: job.messageId, workspaceId: job.workspaceId, status: 'delivered' } satisfies SimStatusJob, { delay: 1500 })
    await q.add('sim-status', { messageId: job.messageId, workspaceId: job.workspaceId, status: 'read' } satisfies SimStatusJob, { delay: 4000 })
  }
  return outcome
}

export async function applySimulatedStatus(ctx: ServiceCtx, job: SimStatusJob) {
  if (ctx.config.production) return
  const conv = await inWorkspace(ctx.db, job.workspaceId, async (tx) => {
    const [row] = await tx.select({ m: schema.messages, c: schema.conversations })
      .from(schema.messages)
      .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
      .where(eq(schema.messages.id, job.messageId)).limit(1)
    if (!row) return null
    return (await applyStatus(tx, row.m.id, row.m.status, job.status, new Date())) ? row.c : null
  })
  if (conv) await publish(ctx.redis, { type: 'message.status', workspaceId: job.workspaceId, conversationId: conv.id, assigneeId: conv.assigneeId, messageId: job.messageId })
}
