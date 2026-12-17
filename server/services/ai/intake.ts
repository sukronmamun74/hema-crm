import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '../../db/schema'
import type { ServiceCtx } from '../context'
import { inWorkspace } from '../context'
import { publish } from '../events'
import { FALLBACK_BETA, aiAvailability, anthropic, errorLabel, escapeData, reserveAiRun, usageOf } from './core'
import { costUsd } from './pricing'
import { INTAKE_VERSION, intakeSystem } from './prompts'

const IntakeSchema = z.object({
  name: z.string().nullable(),
  need: z.string(),
  budget_idr: z.number().nullable(),
  urgency: z.enum(['low', 'medium', 'high']),
  score: z.number(),
  reasons: z.array(z.string()),
  tags: z.array(z.string())
})

const TAG_RE = /^[\p{L}\p{N} _-]{1,30}$/u

/** Intake Agent (FR-AI-02): score a lead from its first messages. A manual score is never overwritten. */
export async function scoreLead(ctx: ServiceCtx, input: { workspaceId: string, leadId: string, requestedBy?: string | null }) {
  const cfg = ctx.config.ai
  const prep = await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    const avail = await aiAvailability(tx, cfg)
    if (avail.state !== 'ok') return { skip: avail.state } as const
    const [lead] = await tx.select().from(schema.leads).where(eq(schema.leads.id, input.leadId)).limit(1)
    if (!lead || lead.deletedAt) return { skip: 'skipped' } as const
    if ((lead.scoreReasons as { source?: string } | null)?.source === 'manual' && !input.requestedBy) return { skip: 'skipped' } as const
    const convs = await tx.select({ id: schema.conversations.id }).from(schema.conversations).where(eq(schema.conversations.contactId, lead.contactId))
    const msgs = convs.length
      ? await tx.select({ body: schema.messages.body }).from(schema.messages).where(and(
          inArray(schema.messages.conversationId, convs.map(c => c.id)), eq(schema.messages.direction, 'in'), eq(schema.messages.isInternalNote, false)
        )).orderBy(asc(schema.messages.createdAt)).limit(20)
      : []
    const notes = await tx.select({ note: schema.followupTasks.note }).from(schema.followupTasks)
      .where(and(eq(schema.followupTasks.leadId, lead.id), eq(schema.followupTasks.kind, 'reminder'))).limit(3)
    const texts = msgs.map(m => m.body).filter((b): b is string => !!b)
    const form = notes.map(n => n.note).filter((n): n is string => !!n && n.includes('form website'))
    if (!texts.length && !form.length && !lead.title) return { skip: 'skipped' } as const
    const [workspace] = await tx.select({ name: schema.workspaces.name }).from(schema.workspaces).where(eq(schema.workspaces.id, input.workspaceId)).limit(1)
    return { lead, texts, form, businessName: workspace?.name ?? 'bisnis kami', spentUsd: avail.spentUsd }
  })
  if ('skip' in prep) return { status: prep.skip ?? 'skipped' }
  const release = await reserveAiRun(ctx, input.workspaceId, 'intake', { spentUsd: prep.spentUsd })
  if (!release) return { status: 'budget' as const }
  try {
    return await runIntake(ctx, input, prep)
  } finally {
    await release()
  }
}

async function runIntake(ctx: ServiceCtx, input: { workspaceId: string, leadId: string, requestedBy?: string | null }, prep: { lead: typeof schema.leads.$inferSelect, texts: string[], form: string[], businessName: string }) {
  const cfg = ctx.config.ai
  const { lead, texts, form, businessName } = prep

  const source = (lead.source ?? {}) as { channel?: string, referral?: { headline?: string } | null }
  const content = [
    `<lead>\nsumber: ${escapeData(source.channel ?? '-')}${source.referral?.headline ? `\niklan: ${escapeData(source.referral.headline)}` : ''}${lead.title ? `\njudul: ${escapeData(lead.title)}` : ''}\n</lead>`,
    ...form.map(f => `<form>${escapeData(f)}</form>`),
    ...texts.map(t => `<customer_message>${escapeData(t)}</customer_message>`),
    'Analisis lead ini.'
  ].join('\n')

  const started = Date.now()
  let row: Partial<typeof schema.aiRuns.$inferInsert> & { status: typeof schema.aiRuns.$inferInsert['status'] }
  let result: z.infer<typeof IntakeSchema> | null = null
  try {
    const res = await anthropic(cfg).beta.messages.parse({
      model: cfg.model,
      max_tokens: 4000,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(IntakeSchema) },
      system: [{ type: 'text', text: intakeSystem(businessName), cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content }]
    })
    const usage = usageOf(res.usage)
    const base = {
      model: res.model, inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite,
      costUsd: costUsd(res.model, usage), latencyMs: Date.now() - started, stopReason: res.stop_reason
    }
    const parsed = res.stop_reason === 'refusal' ? null : IntakeSchema.safeParse(res.parsed_output)
    if (parsed?.success) {
      result = parsed.data
      row = { ...base, status: 'ok', output: { ...result } }
    } else {
      row = { ...base, status: res.stop_reason === 'refusal' ? 'refused' : 'error', error: res.stop_reason === 'refusal' ? 'refusal' : 'invalid_output' }
    }
  } catch (err) {
    if (!(err instanceof Anthropic.APIError) && !(err instanceof Error)) throw err
    ctx.log.warn({ err: errorLabel(err), leadId: lead.id }, 'ai intake failed')
    row = { status: 'error', error: errorLabel(err), latencyMs: Date.now() - started, model: cfg.model }
  }

  await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    const [run] = await tx.insert(schema.aiRuns).values({
      ...row, workspaceId: input.workspaceId, agent: 'intake', leadId: lead.id, requestedBy: input.requestedBy ?? null, promptVersion: INTAKE_VERSION
    }).returning({ id: schema.aiRuns.id })
    if (!result) return
    // Validate before saving (FR-AI-02): clamp numbers, keep only well-formed tags.
    const score = Math.round(Math.min(100, Math.max(0, result.score)))
    const tags = [...new Set([...lead.tags, ...result.tags.map(t => t.trim().toLowerCase()).filter(t => TAG_RE.test(t))])].slice(0, 20)
    const need = result.need.trim().slice(0, 160)
    await tx.update(schema.leads).set({
      score,
      scoreReasons: { source: 'ai', runId: run!.id, reasons: result.reasons.slice(0, 4).map(r => r.slice(0, 200)), urgency: result.urgency, need, budgetIdr: result.budget_idr && result.budget_idr > 0 ? Math.round(result.budget_idr) : null },
      tags,
      ...(lead.title ? {} : { title: need || null }),
      updatedAt: new Date()
    }).where(eq(schema.leads.id, lead.id))
    await tx.insert(schema.activities).values({ workspaceId: input.workspaceId, actorType: 'ai', verb: 'lead.scored', objectType: 'lead', objectId: lead.id, meta: { score, runId: run!.id } })
  })
  await publish(ctx.redis, { type: 'lead.updated', workspaceId: input.workspaceId, leadId: lead.id })
  return { status: row.status }
}
