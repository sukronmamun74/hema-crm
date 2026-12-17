import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '../../db/schema'
import type { ServiceCtx } from '../context'
import { inWorkspace } from '../context'
import { publish } from '../events'
import { FALLBACK_BETA, aiAvailability, anthropic, budgetExhausted, errorLabel, escapeData, monthWebchatSpendUsd, reserveAiRun, usageOf } from './core'
import { CONFIDENCE_THRESHOLD, checkDraft, decideAutoReply, isComplaint } from './guardrails'
import { searchKb } from './kb'
import type { KbHit } from './kb'
import { costUsd } from './pricing'
import { RESPONDER_AUTO_VERSION, RESPONDER_VERSION, responderAutoSystem, responderSystem } from './prompts'
import type { BetaContentBlockParam, BetaMessageParam, BetaTool, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { createOutboundMessage, enqueueOutbound } from '../outbound'
import { queuePush } from '../push'
import { canSendFreeText } from '../window'
import { BOOKING_TOOLS, bookingSystemAddon, loadBookingContext, newBookingState, runBookingTool } from './booking-tools'

const MAX_MSG_CHARS = 1000

const DraftSchema = z.object({
  reply: z.string(),
  confidence: z.number(),
  handoff: z.boolean(),
  handoff_reason: z.string().nullable(),
  kb_used: z.array(z.string())
})

const HISTORY = 20

export type DraftResult = { status: 'ok' | 'handoff' | 'blocked' | 'refused' | 'error' | 'budget' | 'disabled' | 'skipped', runId?: string }

/**
 * Assist-mode draft (FR-AI-03..06, FR-INBOX-09). The draft is only stored for the CS to review;
 * nothing is sent to the customer here. Handoff/refusal/error never fail silently (FR-AI-12).
 */
export async function draftReply(ctx: ServiceCtx, input: { workspaceId: string, conversationId: string, requestedBy?: string | null, force?: boolean }): Promise<DraftResult> {
  const cfg = ctx.config.ai
  const prep = await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    const avail = await aiAvailability(tx, cfg)
    const [conv] = await tx.select().from(schema.conversations).where(eq(schema.conversations.id, input.conversationId)).limit(1)
    if (avail.state !== 'ok') {
      // AI mode with AI unavailable: hand the chat to a person instead of leaving it unanswered (FR-AI-12).
      if (conv?.mode === 'ai' && conv.status === 'open') {
        await tx.update(schema.conversations).set({ mode: 'human', updatedAt: new Date() }).where(eq(schema.conversations.id, conv.id))
        await tx.insert(schema.activities).values({
          workspaceId: input.workspaceId, actorType: 'ai', verb: 'ai.handoff', objectType: 'conversation', objectId: conv.id,
          meta: { status: avail.state, reason: avail.state === 'budget' ? 'Budget AI bulan ini habis' : 'AI tidak aktif' }
        })
        return { skip: avail.state, handedOff: conv } as const
      }
      return { skip: avail.state } as const
    }
    if (!conv || conv.status !== 'open') return { skip: 'skipped' } as const
    if (!input.force && conv.mode !== 'assist' && conv.mode !== 'ai') return { skip: 'skipped' } as const
    const [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, conv.contactId)).limit(1)
    if (!contact || contact.optOutAt || contact.anonymizedAt) return { skip: 'skipped' } as const
    const history = (await tx.select({ direction: schema.messages.direction, senderType: schema.messages.senderType, body: schema.messages.body, mediaMime: schema.messages.mediaMime, createdAt: schema.messages.createdAt })
      .from(schema.messages)
      .where(and(eq(schema.messages.conversationId, conv.id), eq(schema.messages.isInternalNote, false)))
      .orderBy(desc(schema.messages.createdAt)).limit(HISTORY)).reverse()
    const last = history.at(-1)
    // Nothing to answer: the last message is ours (unless the CS explicitly asks).
    if (!last || (last.direction === 'out' && !input.force)) return { skip: 'skipped' } as const
    const recentInbound = history.filter(m => m.direction === 'in').slice(-3).map(m => m.body ?? '').join(' ')
    const kb = await searchKb(tx, recentInbound)
    const [workspace] = await tx.select({ name: schema.workspaces.name }).from(schema.workspaces).where(eq(schema.workspaces.id, input.workspaceId)).limit(1)
    const [lead] = await tx.select({ id: schema.leads.id, title: schema.leads.title, product: schema.leads.product })
      .from(schema.leads).where(and(eq(schema.leads.contactId, contact.id), eq(schema.leads.status, 'open'))).limit(1)
    const webchatSpentUsd = conv.channel === 'webchat' ? await monthWebchatSpendUsd(tx) : undefined
    return { conv, contact, history, kb, lead, businessName: workspace?.name ?? 'bisnis kami', lastInbound: history.filter(m => m.direction === 'in').at(-1)?.body ?? '', spentUsd: avail.spentUsd, webchatSpentUsd }
  })
  if ('skip' in prep) {
    if ('handedOff' in prep && prep.handedOff) {
      await publish(ctx.redis, { type: 'conversation.updated', workspaceId: input.workspaceId, conversationId: prep.handedOff.id, assigneeId: prep.handedOff.assigneeId })
      await queuePush(ctx, { workspaceId: input.workspaceId, kind: 'handoff', conversationId: prep.handedOff.id }).catch(() => {})
    }
    return { status: prep.skip ?? 'skipped' }
  }

  // Hold budget for this run so concurrent runs cannot overshoot the monthly cap together.
  const kind = prep.conv.mode === 'ai' && !input.force ? 'auto' : 'draft'
  const release = await reserveAiRun(ctx, input.workspaceId, kind, { spentUsd: prep.spentUsd, webchatSpentUsd: prep.webchatSpentUsd })
  if (!release) {
    // Hand the chat to a person when this run could not fit even with nothing else in flight (the
    // budget is effectively used up). A refusal caused only by other runs' reservations is
    // temporary: the next inbound message retries (litar 4 L-1, R-4).
    if (prep.conv.mode === 'ai' && budgetExhausted(ctx.config.ai.monthlyBudgetUsd, kind, prep.spentUsd, prep.webchatSpentUsd)) await handOffForBudget(ctx, input.workspaceId, prep.conv)
    return { status: 'budget' }
  }
  try {
    return await composeReply(ctx, input, prep)
  } finally {
    await release()
  }
}

type DraftInput = { workspaceId: string, conversationId: string, requestedBy?: string | null, force?: boolean }
type HistoryMsg = Pick<typeof schema.messages.$inferSelect, 'direction' | 'senderType' | 'body' | 'mediaMime' | 'createdAt'>
type Prep = { conv: Conv, contact: typeof schema.contacts.$inferSelect, history: HistoryMsg[], kb: KbHit[], lead: { id: string, title: string | null, product: string | null } | undefined, businessName: string, lastInbound: string }

/** The budget ran out between the check and the run: a person takes over the AI-mode chat (FR-AI-12). */
async function handOffForBudget(ctx: ServiceCtx, workspaceId: string, conv: Conv) {
  await inWorkspace(ctx.db, workspaceId, async (tx) => {
    await tx.update(schema.conversations).set({ mode: 'human', updatedAt: new Date() }).where(eq(schema.conversations.id, conv.id))
    await tx.insert(schema.activities).values({
      workspaceId, actorType: 'ai', verb: 'ai.handoff', objectType: 'conversation', objectId: conv.id,
      meta: { status: 'budget', reason: conv.channel === 'webchat' ? 'Jatah budget AI untuk chat website habis' : 'Budget AI bulan ini habis' }
    })
  })
  await publish(ctx.redis, { type: 'conversation.updated', workspaceId, conversationId: conv.id, assigneeId: conv.assigneeId })
}

async function composeReply(ctx: ServiceCtx, input: DraftInput, prep: Prep): Promise<DraftResult> {
  const cfg = ctx.config.ai
  const { conv, contact, history, kb, lead, businessName, lastInbound } = prep
  const kbBlock = kbXml(kb)
  const convBlock = history.map((m) => {
    // Long messages are trimmed: they rarely help a reply and would inflate cost (SEC-AI-5).
    const raw = m.body ?? (m.mediaMime ? `[lampiran ${m.mediaMime}]` : '')
    const text = escapeData(raw.length > MAX_MSG_CHARS ? `${raw.slice(0, MAX_MSG_CHARS)}…` : raw)
    return m.direction === 'in' ? `<customer_message>${text}</customer_message>` : `<cs_message>${text}</cs_message>`
  }).join('\n')
  const contactBlock = `nama: ${escapeData(contact.name ?? '-')}${lead?.title ? `\nminat: ${escapeData(lead.title)}` : ''}${lead?.product ? `\nproduk: ${escapeData(lead.product)}` : ''}`
  if (conv.mode === 'ai' && !input.force) {
    return autoReply(ctx, { workspaceId: input.workspaceId, conv, lead: lead ?? null, kb, lastInbound, businessName, userContent: `<kb>\n${kbBlock}\n</kb>\n\n<contact>\n${contactBlock}\n</contact>\n\n<conversation>\n${convBlock}\n</conversation>\n\nBalas pesan terakhir pelanggan ini.` })
  }

  const started = Date.now()
  let runRow: Partial<typeof schema.aiRuns.$inferInsert> & { status: typeof schema.aiRuns.$inferInsert['status'] }
  try {
    const res = await anthropic(cfg).beta.messages.parse({
      model: cfg.model,
      max_tokens: 8000,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(DraftSchema) },
      system: [{ type: 'text', text: responderSystem(businessName), cache_control: { type: 'ephemeral' } }],
      messages: [{
        role: 'user',
        content: `<kb>\n${kbBlock}\n</kb>\n\n<contact>\n${contactBlock}\n</contact>\n\n<conversation>\n${convBlock}\n</conversation>\n\nTulis draf balasan CS berikutnya untuk pelanggan ini.`
      }]
    })
    const usage = usageOf(res.usage)
    const base = {
      model: res.model, inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite,
      costUsd: costUsd(res.model, usage), latencyMs: Date.now() - started, stopReason: res.stop_reason
    }
    const parsed = res.stop_reason === 'refusal' ? null : DraftSchema.safeParse(res.parsed_output)
    if (!parsed?.success) {
      runRow = { ...base, status: res.stop_reason === 'refusal' ? 'refused' : 'error', handoff: true, error: res.stop_reason === 'refusal' ? (res.stop_details?.category ?? 'refusal') : 'invalid_output' }
    } else {
      const d = parsed.data
      const confidence = Math.min(1, Math.max(0, d.confidence))
      const kbText = kb.map(a => `${a.title}\n${a.body}`).join('\n')
      const findings = checkDraft(d.reply, kbText, cfg.allowedDomains)
      const complaint = isComplaint(lastInbound)
      const handoff = d.handoff || complaint || confidence < CONFIDENCE_THRESHOLD
      const status = findings.length ? 'blocked' : handoff ? 'handoff' : 'ok'
      runRow = {
        ...base,
        status,
        confidence,
        handoff,
        output: {
          // A blocked draft is not shown as sendable text; the CS sees only the reasons.
          reply: findings.length ? null : d.reply.trim(),
          findings,
          handoffReason: d.handoff_reason ?? (complaint ? 'Pelanggan terdeteksi komplain' : confidence < CONFIDENCE_THRESHOLD ? 'AI kurang yakin' : null),
          kbUsed: d.kb_used.filter(id => kb.some(a => a.id === id))
        }
      }
    }
  } catch (err) {
    if (!(err instanceof Anthropic.APIError) && !(err instanceof Error)) throw err
    ctx.log.warn({ err: errorLabel(err), conversationId: conv.id }, 'ai draft failed')
    runRow = { status: 'error', handoff: true, error: errorLabel(err), latencyMs: Date.now() - started, model: cfg.model }
  }

  const run = await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    // Earlier drafts for this conversation that the CS hasn't acted on are superseded.
    await tx.update(schema.aiRuns).set({ dismissedAt: new Date() }).where(and(
      eq(schema.aiRuns.conversationId, conv.id), eq(schema.aiRuns.agent, 'responder'), isNull(schema.aiRuns.usedAt), isNull(schema.aiRuns.dismissedAt)
    ))
    const [row] = await tx.insert(schema.aiRuns).values({
      ...runRow,
      workspaceId: input.workspaceId,
      agent: 'responder',
      conversationId: conv.id,
      leadId: lead?.id ?? null,
      requestedBy: input.requestedBy ?? null,
      promptVersion: RESPONDER_VERSION
    }).returning({ id: schema.aiRuns.id })
    await tx.insert(schema.activities).values({
      workspaceId: input.workspaceId, actorType: 'ai', verb: runRow.handoff ? 'ai.handoff' : 'ai.drafted', objectType: 'conversation', objectId: conv.id,
      meta: { runId: row!.id, status: runRow.status }
    })
    return row!
  })
  await publish(ctx.redis, { type: 'ai.draft', workspaceId: input.workspaceId, conversationId: conv.id, assigneeId: conv.assigneeId })
  return { status: runRow.status, runId: run.id }
}

function kbXml(kb: KbHit[]) {
  return kb.length
    ? kb.map(a => `<article id="${a.id}" title="${escapeData(a.title)}">\n${escapeData(a.body)}\n</article>`).join('\n')
    : '(tidak ada artikel yang relevan)'
}

// ---------------------------------------------------------------------------------------------
// AI mode (FR-AI-04, FR-AI-07): the reply is sent without a human in between, so every
// guardrail failure, low confidence, complaint or refusal hands the chat to a person instead.

export const HANDOFF_TEXT = 'Sebentar ya Kak, saya sambungkan ke tim kami. Mohon ditunggu 🙏'
const AUTO_MAX_TURNS = 4
const MAX_SEARCHES = 2

// Strict schemas: the model can only produce these shapes. The workspace is never a tool
// argument; it comes from the job (SEC-AI-3).
export const AUTO_TOOLS: BetaTool[] = [
  {
    name: 'search_kb',
    description: 'Cari artikel di basis pengetahuan bisnis (layanan, harga, jadwal, area layanan, kebijakan). Pakai bila <kb> belum memuat jawaban.',
    strict: true,
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Kata kunci pencarian, maksimal 100 karakter.' } }, required: ['query'], additionalProperties: false }
  },
  {
    name: 'handoff_to_human',
    description: 'Serahkan percakapan ke CS manusia: pelanggan komplain/marah, minta bicara dengan orang, masalah pembayaran, medis/keamanan, atau informasi tidak tersedia.',
    strict: true,
    input_schema: { type: 'object', properties: { reason: { type: 'string', description: 'Alasan singkat untuk CS, Bahasa Indonesia.' } }, required: ['reason'], additionalProperties: false }
  }
]
const SearchInput = z.object({ query: z.string().max(500) })
const HandoffInput = z.object({ reason: z.string().max(500) })

type Conv = typeof schema.conversations.$inferSelect

/** Content blocks of a parsed response, as request params (drops SDK-only fields like parsed_output). */
function asParams(content: { type: string }[]): BetaContentBlockParam[] {
  return content.map(b => (b.type === 'text' ? { type: 'text', text: (b as unknown as { text: string }).text } : b) as BetaContentBlockParam)
}

async function autoReply(ctx: ServiceCtx, input: { workspaceId: string, conv: Conv, lead: { id: string } | null, kb: KbHit[], lastInbound: string, businessName: string, userContent: string }): Promise<DraftResult> {
  const cfg = ctx.config.ai
  const started = Date.now()
  const messages: BetaMessageParam[] = [{ role: 'user', content: input.userContent }]
  const seen = new Map(input.kb.map(a => [a.id, a]))
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }
  let model = cfg.model
  let stopReason: string | null = null
  let searches = 0
  let handoffReason: string | null = null
  let reply: string | null = null
  let confidence: number | null = null
  let findings: string[] = []
  let kbUsed: string[] = []
  let error: string | null = null
  let refused = false
  const booking = await loadBookingContext(ctx, input.workspaceId)
  const bState = newBookingState()
  const tools = booking.on ? [...AUTO_TOOLS, ...BOOKING_TOOLS] : AUTO_TOOLS
  const system: { type: 'text', text: string }[] = [{ type: 'text', text: responderAutoSystem(input.businessName) }]
  if (booking.on) system.push({ type: 'text', text: bookingSystemAddon(booking) })

  try {
    for (let turn = 0; turn < AUTO_MAX_TURNS; turn++) {
      const res = await anthropic(cfg).beta.messages.create({
        model: cfg.model,
        max_tokens: 8000,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        // Tools + system are stable and cached; the top-level marker also caches the growing
        // conversation between tool turns.
        cache_control: { type: 'ephemeral' },
        output_config: { effort: 'low', format: betaZodOutputFormat(DraftSchema) },
        system,
        tools,
        tool_choice: { type: 'auto' },
        messages
      })
      const u = usageOf(res.usage)
      totals.input += u.input
      totals.output += u.output
      totals.cacheRead += u.cacheRead
      totals.cacheWrite += u.cacheWrite
      totals.cost += costUsd(res.model, u)
      model = res.model
      stopReason = res.stop_reason

      if (res.stop_reason === 'refusal') {
        refused = true
        handoffReason = 'AI menolak permintaan ini'
        error = res.stop_details?.category ?? 'refusal'
        break
      }
      if (res.stop_reason === 'tool_use') {
        const results: BetaToolResultBlockParam[] = []
        for (const block of res.content) {
          if (block.type !== 'tool_use') continue
          if (block.name === 'handoff_to_human') {
            handoffReason = HandoffInput.safeParse(block.input).data?.reason.slice(0, 200) || 'AI meminta bantuan CS'
          } else if (block.name === 'search_kb' && searches < MAX_SEARCHES) {
            searches++
            const q = SearchInput.safeParse(block.input)
            const hits = q.success ? await inWorkspace(ctx.db, input.workspaceId, tx => searchKb(tx, q.data.query.slice(0, 100))) : []
            for (const h of hits) seen.set(h.id, h)
            results.push({ type: 'tool_result', tool_use_id: block.id, content: q.success ? kbXml(hits) : 'Input tidak valid', is_error: !q.success })
          } else if (block.name === 'search_kb') {
            results.push({ type: 'tool_result', tool_use_id: block.id, content: 'Batas pencarian tercapai. Jawab dengan informasi yang ada atau serahkan ke CS.', is_error: true })
          } else if (block.name === 'check_slot' || block.name === 'create_booking') {
            const o = await runBookingTool(ctx, { workspaceId: input.workspaceId, conv: input.conv, leadId: input.lead?.id ?? null }, booking, bState, block)
            results.push(o.result)
            if (o.handoff && !handoffReason) handoffReason = o.handoff
          } else {
            results.push({ type: 'tool_result', tool_use_id: block.id, content: 'Alat tidak dikenal.', is_error: true })
          }
        }
        if (handoffReason) break
        messages.push({ role: 'assistant', content: asParams(res.content) }, { role: 'user', content: results })
        continue
      }
      // Final answer: the last text block holds the JSON (structured output). Earlier text
      // blocks (a short preamble before a tool call) are ignored.
      const lastText = [...res.content].reverse().find(b => b.type === 'text')
      const parsed = DraftSchema.safeParse(safeJson(lastText?.type === 'text' ? lastText.text : ''))
      if (!parsed.success) {
        error = res.stop_reason === 'max_tokens' ? 'max_tokens' : 'invalid_output'
        handoffReason = 'AI gagal menyusun jawaban'
        break
      }
      const d = parsed.data
      kbUsed = d.kb_used.filter(id => seen.has(id))
      const decision = decideAutoReply(d, { kbText: [...seen.values()].map(a => `${a.title}\n${a.body}`).join('\n'), allowedDomains: cfg.allowedDomains, lastInbound: input.lastInbound })
      confidence = decision.confidence
      findings = decision.findings
      handoffReason = decision.handoffReason
      reply = decision.reply
      break
    }
    if (!reply && !handoffReason) handoffReason = 'AI butuh terlalu banyak langkah'
  } catch (err) {
    if (!(err instanceof Anthropic.APIError) && !(err instanceof Error)) throw err
    ctx.log.warn({ err: errorLabel(err), name: (err as Error).name, conversationId: input.conv.id }, 'ai auto reply failed')
    error = errorLabel(err)
    handoffReason = 'AI sedang bermasalah'
  }

  const status: DraftResult['status'] = reply ? 'ok' : refused ? 'refused' : error ? 'error' : findings.length ? 'blocked' : 'handoff'
  const outcome = await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    // Re-read: a CS may have taken over or answered while the model was thinking.
    const [conv] = await tx.select().from(schema.conversations).where(eq(schema.conversations.id, input.conv.id)).limit(1)
    const [lastMsg] = await tx.select({ direction: schema.messages.direction }).from(schema.messages)
      .where(and(eq(schema.messages.conversationId, input.conv.id), eq(schema.messages.isInternalNote, false)))
      .orderBy(desc(schema.messages.createdAt)).limit(1)
    const stillOurs = !!conv && conv.status === 'open' && conv.mode === 'ai' && lastMsg?.direction === 'in'
    const canSend = stillOurs && canSendFreeText(conv.channel, conv.lastInboundAt)
    const text = reply ?? HANDOFF_TEXT
    const msg = canSend ? await createOutboundMessage(tx, { workspaceId: input.workspaceId, conversationId: conv.id, senderType: 'ai', body: text }) : null
    const handoff = !reply || (stillOurs && !canSend)
    if (handoff && stillOurs) {
      await tx.update(schema.conversations).set({ mode: 'human', updatedAt: new Date() }).where(eq(schema.conversations.id, conv.id))
    }
    const [run] = await tx.insert(schema.aiRuns).values({
      workspaceId: input.workspaceId,
      agent: 'responder',
      status: stillOurs ? status : 'handoff',
      conversationId: input.conv.id,
      leadId: input.lead?.id ?? null,
      model,
      promptVersion: booking.on ? `${RESPONDER_AUTO_VERSION}-booking` : RESPONDER_AUTO_VERSION,
      inputTokens: totals.input,
      outputTokens: totals.output,
      cacheReadTokens: totals.cacheRead,
      cacheWriteTokens: totals.cacheWrite,
      costUsd: totals.cost,
      latencyMs: Date.now() - started,
      stopReason,
      confidence,
      handoff,
      error,
      // Auto-sent replies are "used" as-is; nothing waits for the CS.
      usedAt: msg && reply ? new Date() : null,
      edited: msg && reply ? false : null,
      dismissedAt: msg && reply ? null : new Date(),
      output: { reply, autoSent: !!(msg && reply), messageId: msg?.id ?? null, handoffReason: handoff ? (handoffReason ?? 'Percakapan diambil alih CS') : null, findings, kbUsed, searches, bookingIds: bState.bookingIds }
    }).returning({ id: schema.aiRuns.id })
    if (bState.bookingIds.length) {
      await tx.update(schema.bookings).set({ aiRunId: run!.id }).where(and(eq(schema.bookings.workspaceId, input.workspaceId), inArray(schema.bookings.id, bState.bookingIds)))
    }
    await tx.insert(schema.activities).values({
      workspaceId: input.workspaceId, actorType: 'ai', verb: handoff ? 'ai.handoff' : 'ai.replied', objectType: 'conversation', objectId: input.conv.id,
      meta: { runId: run!.id, status, reason: handoff ? handoffReason : null }
    })
    return { runId: run!.id, messageId: msg?.id ?? null, handoff: handoff && stillOurs, assigneeId: conv?.assigneeId ?? null }
  })

  if (outcome.messageId) {
    await enqueueOutbound(ctx, input.workspaceId, outcome.messageId)
    await publish(ctx.redis, { type: 'message.created', workspaceId: input.workspaceId, conversationId: input.conv.id, assigneeId: outcome.assigneeId, messageId: outcome.messageId })
  }
  if (outcome.handoff) {
    await publish(ctx.redis, { type: 'conversation.updated', workspaceId: input.workspaceId, conversationId: input.conv.id, assigneeId: outcome.assigneeId })
    await queuePush(ctx, { workspaceId: input.workspaceId, kind: 'handoff', conversationId: input.conv.id }).catch(() => {})
  }
  await publish(ctx.redis, { type: 'ai.draft', workspaceId: input.workspaceId, conversationId: input.conv.id, assigneeId: outcome.assigneeId })
  for (const bookingId of bState.bookingIds) await publish(ctx.redis, { type: 'booking.updated', workspaceId: input.workspaceId, bookingId })
  if (bState.bookingIds.length) await queuePush(ctx, { workspaceId: input.workspaceId, kind: 'booking', conversationId: input.conv.id }).catch(() => {})
  return { status, runId: outcome.runId }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
