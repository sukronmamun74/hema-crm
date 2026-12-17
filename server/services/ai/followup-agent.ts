import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '../../db/schema'
import type { ServiceCtx } from '../context'
import { inWorkspace } from '../context'
import { FALLBACK_BETA, aiAvailability, anthropic, errorLabel, escapeData, reserveAiRun, usageOf, warnBudgetOnce } from './core'
import { checkDraft } from './guardrails'
import { searchKb } from './kb'
import { costUsd } from './pricing'
import { FOLLOWUP_VERSION, followupSystem } from './prompts'
import { WORKSPACE_AI_PER_HOUR, withinAiQuota } from './jobs'

export const FOLLOWUP_MAX_CHARS = 300
const HISTORY = 10

const Out = z.object({ message: z.string() })

/**
 * Follow-up Agent (FR-AI-08): rewrites a follow-up step for one lead. Returns null when the
 * fixed text should be used instead (AI off, over budget, refused, too long, guardrail hit).
 * Nothing is sent here; the caller sends the result through the normal outbound path.
 */
export async function personalizeFollowup(ctx: ServiceCtx, input: { workspaceId: string, contactId: string, leadId: string | null, guidance: string }): Promise<string | null> {
  const cfg = ctx.config.ai
  if (!(await withinAiQuota(ctx.redis, `ws:${input.workspaceId}`, WORKSPACE_AI_PER_HOUR))) return null
  const prep = await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    const avail = await aiAvailability(tx, cfg)
    if (avail.state !== 'ok') return null
    const [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, input.contactId)).limit(1)
    if (!contact || contact.optOutAt || contact.anonymizedAt) return null
    const [conv] = await tx.select({ id: schema.conversations.id }).from(schema.conversations)
      .where(eq(schema.conversations.contactId, contact.id)).orderBy(desc(schema.conversations.lastMessageAt)).limit(1)
    const history = conv
      ? (await tx.select({ direction: schema.messages.direction, body: schema.messages.body }).from(schema.messages)
          .where(and(eq(schema.messages.conversationId, conv.id), eq(schema.messages.isInternalNote, false)))
          .orderBy(desc(schema.messages.createdAt)).limit(HISTORY)).reverse()
      : []
    const [lead] = input.leadId ? await tx.select({ title: schema.leads.title }).from(schema.leads).where(eq(schema.leads.id, input.leadId)).limit(1) : []
    const kb = await searchKb(tx, `${input.guidance} ${history.filter(m => m.direction === 'in').map(m => m.body ?? '').join(' ')}`, 3)
    const [ws] = await tx.select({ name: schema.workspaces.name }).from(schema.workspaces).where(eq(schema.workspaces.id, input.workspaceId)).limit(1)
    return { contact, history, lead, kb, businessName: ws?.name ?? 'bisnis kami', conversationId: conv?.id ?? null, spentUsd: avail.spentUsd }
  })
  if (!prep) return null
  const release = await reserveAiRun(ctx, input.workspaceId, 'followup', { spentUsd: prep.spentUsd })
  if (!release) return null
  try {
    const trim = (s: string) => escapeData(s.length > 600 ? `${s.slice(0, 600)}…` : s)
    const conv = prep.history.map(m => m.direction === 'in' ? `<customer_message>${trim(m.body ?? '')}</customer_message>` : `<cs_message>${trim(m.body ?? '')}</cs_message>`).join('\n')
    const kbBlock = prep.kb.map(a => `<article title="${escapeData(a.title)}">\n${escapeData(a.body)}\n</article>`).join('\n') || '(kosong)'
    const started = Date.now()
    let message: string | null = null
    let run: Partial<typeof schema.aiRuns.$inferInsert> & { status: typeof schema.aiRuns.$inferInsert['status'] }
    try {
      const res = await anthropic(cfg).beta.messages.parse({
        model: cfg.model,
        max_tokens: 4000,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        output_config: { effort: 'low', format: betaZodOutputFormat(Out) },
        system: [{ type: 'text', text: followupSystem(prep.businessName), cache_control: { type: 'ephemeral' } }],
        messages: [{
          role: 'user',
          content: `<guidance>${escapeData(input.guidance)}</guidance>\n\n<kb>\n${kbBlock}\n</kb>\n\n<contact>nama: ${escapeData(prep.contact.name ?? '-')}${prep.lead?.title ? `\nminat: ${escapeData(prep.lead.title)}` : ''}</contact>\n\n<conversation>\n${conv || '(belum ada)'}\n</conversation>`
        }]
      })
      const usage = usageOf(res.usage)
      const base = { model: res.model, inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite, costUsd: costUsd(res.model, usage), latencyMs: Date.now() - started, stopReason: res.stop_reason }
      const parsed = res.stop_reason === 'refusal' ? null : Out.safeParse(res.parsed_output)
      if (!parsed?.success) {
        run = { ...base, status: res.stop_reason === 'refusal' ? 'refused' : 'error', error: res.stop_reason === 'refusal' ? (res.stop_details?.category ?? 'refusal') : 'invalid_output' }
      } else {
        const text = parsed.data.message.trim()
        // The guidance itself counts as allowed facts: it was written by the business.
        const findings = checkDraft(text, `${input.guidance}\n${prep.kb.map(a => a.body).join('\n')}`, cfg.allowedDomains)
        if (text.length > FOLLOWUP_MAX_CHARS) findings.push('too_long')
        run = { ...base, status: findings.length ? 'blocked' : 'ok', output: { message: findings.length ? null : text, findings } }
        if (!findings.length) message = text
      }
    } catch (err) {
      if (!(err instanceof Anthropic.APIError) && !(err instanceof Error)) throw err
      ctx.log.warn({ err: errorLabel(err) }, 'followup agent failed')
      run = { status: 'error', error: errorLabel(err), latencyMs: Date.now() - started, model: cfg.model }
    }
    await inWorkspace(ctx.db, input.workspaceId, tx => tx.insert(schema.aiRuns).values({
      ...run, workspaceId: input.workspaceId, agent: 'followup', conversationId: prep.conversationId, leadId: input.leadId, promptVersion: FOLLOWUP_VERSION
    }))
    await warnBudgetOnce(ctx, input.workspaceId).catch(() => {})
    return message
  } finally {
    await release()
  }
}
