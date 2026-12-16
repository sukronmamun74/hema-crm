import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '../../db/schema'
import type { ServiceCtx } from '../context'
import { inWorkspace } from '../context'
import { publish } from '../events'
import { FALLBACK_BETA, aiAvailability, anthropic, errorLabel, escapeData, usageOf } from './core'
import { checkDraft, isComplaint } from './guardrails'
import { searchKb } from './kb'
import { costUsd } from './pricing'
import { RESPONDER_VERSION, responderSystem } from './prompts'

const MAX_MSG_CHARS = 1000

const DraftSchema = z.object({
  reply: z.string(),
  confidence: z.number(),
  handoff: z.boolean(),
  handoff_reason: z.string().nullable(),
  kb_used: z.array(z.string())
})

export const CONFIDENCE_THRESHOLD = 0.7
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
    if (avail.state !== 'ok') return { skip: avail.state } as const
    const [conv] = await tx.select().from(schema.conversations).where(eq(schema.conversations.id, input.conversationId)).limit(1)
    if (!conv || conv.status !== 'open') return { skip: 'skipped' } as const
    if (!input.force && conv.mode !== 'assist') return { skip: 'skipped' } as const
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
    return { conv, contact, history, kb, lead, businessName: workspace?.name ?? 'bisnis kami', lastInbound: history.filter(m => m.direction === 'in').at(-1)?.body ?? '' }
  })
  if ('skip' in prep) return { status: prep.skip ?? 'skipped' }

  const { conv, contact, history, kb, lead, businessName, lastInbound } = prep
  const kbBlock = kb.length
    ? kb.map(a => `<article id="${a.id}" title="${escapeData(a.title)}">\n${escapeData(a.body)}\n</article>`).join('\n')
    : '(tidak ada artikel yang relevan)'
  const convBlock = history.map((m) => {
    // Long messages are trimmed: they rarely help a reply and would inflate cost (SEC-AI-5).
    const raw = m.body ?? (m.mediaMime ? `[lampiran ${m.mediaMime}]` : '')
    const text = escapeData(raw.length > MAX_MSG_CHARS ? `${raw.slice(0, MAX_MSG_CHARS)}…` : raw)
    return m.direction === 'in' ? `<customer_message>${text}</customer_message>` : `<cs_message>${text}</cs_message>`
  }).join('\n')
  const contactBlock = `nama: ${escapeData(contact.name ?? '-')}${lead?.title ? `\nminat: ${escapeData(lead.title)}` : ''}${lead?.product ? `\nproduk: ${escapeData(lead.product)}` : ''}`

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
