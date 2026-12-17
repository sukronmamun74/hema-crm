import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '../../db/schema'
import type { AppTx, ServiceCtx } from '../context'
import { inWorkspace } from '../context'
import { QUEUE, getQueue } from '../queues'
import type { AiJob } from '../queues'
import { FALLBACK_BETA, aiAvailability, anthropic, errorLabel, escapeData, reserveAiRun, usageOf } from './core'
import { checkDraft } from './guardrails'
import { costUsd } from './pricing'
import { ANALYST_VERSION, analystSystem } from './prompts'

/**
 * Analyst Agent (FR-AI-08, FR-RPT-14). Every morning it turns yesterday's aggregate numbers into a
 * short summary with three recommendations for the owner. The model only ever sees counts,
 * percentages, durations and channel/stage/reason LABELS: no contact names, phone numbers,
 * message text or user names (security.md §7, litar Fase 5 threat model).
 */

const WIB_MS = 7 * 3_600_000
const MAX_WORDS = 200
const MAX_SUMMARY_CHARS = 1500
const MAX_REC_CHARS = 200

const AnalystSchema = z.object({
  summary: z.string(),
  recommendations: z.array(z.string())
})
export type AnalystOutput = z.infer<typeof AnalystSchema>

/** "YYYY-MM-DD" of the WIB calendar day `daysAgo` days before `now`. */
export function wibDay(now = new Date(), daysAgo = 0) {
  return new Date(now.getTime() + WIB_MS - daysAgo * 86_400_000).toISOString().slice(0, 10)
}

/** UTC instant of 00:00 WIB on `day`. */
export function wibDayStart(day: string) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - WIB_MS)
}

const LABEL_RE = /^[\p{L}\p{N} &/()._-]{1,40}$/u
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`
type Row = Record<string, unknown>
const n = (v: unknown) => (v == null ? 0 : Number(v))
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null)
const round1 = (v: unknown) => (v == null ? null : Math.round(Number(v) * 10) / 10)

/**
 * Aggregate metrics for one WIB day plus a 7-day baseline. Pure SQL counts; labels are limited to
 * channel enum values, pipeline stage names and the workspace's configured lost reasons.
 */
export async function collectDailyMetrics(tx: AppTx, workspaceId: string, day: string) {
  const from = wibDayStart(day)
  const to = new Date(from.getTime() + 86_400_000)
  const base = new Date(from.getTime() - 7 * 86_400_000)
  const rows = async (q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as Row[]

  const [ws] = await rows(sql`select settings from workspaces where id = ${workspaceId}`)
  const settings = (ws?.settings ?? {}) as { lostReasons?: string[] }
  const knownReasons = new Set((settings.lostReasons ?? []).map(r => r.toLowerCase()))

  const [leads] = await rows(sql`
    select count(*) filter (where created_at >= ${ts(from)} and created_at < ${ts(to)}) as new_day,
           count(*) filter (where created_at >= ${ts(base)} and created_at < ${ts(from)}) as new_base,
           count(*) filter (where created_at >= ${ts(from)} and created_at < ${ts(to)} and score >= 70) as hot_day,
           count(*) filter (where status = 'won' and closed_at >= ${ts(from)} and closed_at < ${ts(to)}) as won_day,
           coalesce(sum(value_idr) filter (where status = 'won' and closed_at >= ${ts(from)} and closed_at < ${ts(to)}), 0) as won_value_day,
           count(*) filter (where status = 'won' and closed_at >= ${ts(base)} and closed_at < ${ts(from)}) as won_base,
           count(*) filter (where status = 'lost' and closed_at >= ${ts(from)} and closed_at < ${ts(to)}) as lost_day,
           count(*) filter (where status = 'open') as open_now
    from leads where deleted_at is null`)

  const sources = await rows(sql`
    select coalesce(source->>'channel', 'lainnya') as label, count(*) as n
    from leads where deleted_at is null and created_at >= ${ts(from)} and created_at < ${ts(to)}
    group by 1 order by 2 desc limit 8`)

  const lost = await rows(sql`
    select lower(coalesce(lost_reason, '')) as label, count(*) as n
    from leads where deleted_at is null and status = 'lost' and closed_at >= ${ts(from)} and closed_at < ${ts(to)}
    group by 1`)
  const lostReasons: Record<string, number> = {}
  for (const r of lost) {
    const label = String(r.label)
    const key = knownReasons.has(label) && LABEL_RE.test(label) ? label : 'lainnya'
    lostReasons[key] = (lostReasons[key] ?? 0) + n(r.n)
  }

  const bucket = (rs: Row[]) => {
    const out: Record<string, number> = {}
    for (const r of rs) {
      const key = LABEL_RE.test(String(r.label)) ? String(r.label) : 'lainnya'
      out[key] = (out[key] ?? 0) + n(r.n)
    }
    return out
  }

  const stages = await rows(sql`
    select s.name as label, count(l.id) as n
    from stages s join pipelines p on p.id = s.pipeline_id and p.is_default
    left join leads l on l.stage_id = s.id and l.deleted_at is null and l.status = 'open'
    group by s.id, s.name, s.position order by s.position`)

  const [frt] = await rows(sql`
    with firsts as (
      select c.id, min(m.created_at) as first_in
      from conversations c join messages m on m.conversation_id = c.id and m.direction = 'in'
      group by c.id
      having min(m.created_at) >= ${ts(from)} and min(m.created_at) < ${ts(to)}
    ), resp as (
      select f.first_in,
        (select min(o.created_at) from messages o where o.conversation_id = f.id and o.direction = 'out'
           and o.is_internal_note = false and o.sender_type in ('user', 'ai') and o.created_at >= f.first_in) as first_out
      from firsts f
    )
    select count(*) as total, count(first_out) as responded,
      percentile_cont(0.5) within group (order by extract(epoch from first_out - first_in)) filter (where first_out is not null) as median_s,
      count(*) filter (where first_out is not null and first_out - first_in <= interval '5 minutes') as within_5m
    from resp`)

  const [waiting] = await rows(sql`
    select count(*) as n from conversations c
    where c.status = 'open' and c.last_inbound_at is not null
      and c.last_inbound_at >= coalesce(c.last_message_at, c.last_inbound_at)`)

  const [fup] = await rows(sql`
    select count(*) filter (where status = 'sent' or status = 'replied') as sent,
           count(*) filter (where status = 'replied') as replied,
           count(*) filter (where status = 'failed') as failed
    from followup_tasks where kind = 'auto' and updated_at >= ${ts(from)} and updated_at < ${ts(to)}`)

  const [ai] = await rows(sql`
    select count(*) filter (where agent = 'responder' and prompt_version not like 'responder-auto%' and status = 'ok') as drafts,
           count(*) filter (where agent = 'responder' and prompt_version not like 'responder-auto%' and used_at is not null) as drafts_used,
           count(*) filter (where agent = 'responder' and prompt_version not like 'responder-auto%' and used_at is not null and edited = false) as drafts_unedited,
           count(*) filter (where agent = 'responder' and prompt_version like 'responder-auto%' and status = 'ok' and handoff = false) as auto_replies,
           count(*) filter (where agent = 'responder' and (handoff or status = 'blocked')) as handoffs,
           coalesce(sum(cost_usd), 0) as cost_usd
    from ai_runs where created_at >= ${ts(from)} and created_at < ${ts(to)}`)

  const newDay = n(leads?.new_day)
  const total = n(frt?.total)
  const responded = n(frt?.responded)
  return {
    hari: day,
    lead: {
      baru: newDay,
      rata_rata_7_hari_sebelumnya: round1(n(leads?.new_base) / 7),
      lead_panas_baru_skor_70_plus: n(leads?.hot_day),
      menang: n(leads?.won_day),
      nilai_menang_rupiah: n(leads?.won_value_day),
      menang_rata_rata_7_hari: round1(n(leads?.won_base) / 7),
      gagal: n(leads?.lost_day),
      alasan_gagal: lostReasons,
      masih_terbuka_total: n(leads?.open_now),
      sumber_lead_baru: bucket(sources),
      lead_terbuka_per_tahap: Object.fromEntries(stages.filter(r => LABEL_RE.test(String(r.label))).map(r => [String(r.label), n(r.n)]))
    },
    chat: {
      percakapan_baru: total,
      dibalas: responded,
      persen_dibalas: pct(responded, total),
      median_respons_pertama_menit: frt?.median_s == null ? null : round1(Number(frt.median_s) / 60),
      persen_dibalas_dalam_5_menit: pct(n(frt?.within_5m), total),
      menunggu_balasan_sekarang: n(waiting?.n)
    },
    follow_up: { terkirim: n(fup?.sent), dibalas_pelanggan: n(fup?.replied), gagal: n(fup?.failed) },
    ai: {
      draf: n(ai?.drafts),
      draf_dipakai: n(ai?.drafts_used),
      draf_dipakai_tanpa_edit: n(ai?.drafts_unedited),
      balasan_otomatis: n(ai?.auto_replies),
      diserahkan_ke_cs: n(ai?.handoffs),
      biaya_usd: Math.round(n(ai?.cost_usd) * 100) / 100
    }
  }
}
export type DailyMetrics = Awaited<ReturnType<typeof collectDailyMetrics>>

/**
 * Clean the model output before it is stored and shown: plain text, word cap, exactly three
 * recommendations, and no links, phone numbers or prices that the metrics do not contain.
 */
export function sanitizeAnalystOutput(out: AnalystOutput): AnalystOutput | null {
  const clean = (s: string) => s.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim()
  const words = clean(out.summary).split(' ').filter(Boolean)
  const summary = words.slice(0, MAX_WORDS).join(' ') + (words.length > MAX_WORDS ? '…' : '')
  const recommendations = out.recommendations.map(r => clean(r)).filter(Boolean).slice(0, 3)
  // Exactly three, each short; anything else is shown as "not available", never partially (SEC-ANL-3).
  if (!summary || summary.length > MAX_SUMMARY_CHARS || recommendations.length !== 3 || recommendations.some(r => r.length > MAX_REC_CHARS)) return null
  // Same guardrail as customer replies: a link or long number here would come from nowhere.
  const findings = checkDraft([summary, ...recommendations].join('\n'), '').filter(f => f === 'link_not_allowed' || f === 'number_not_in_kb' || f === 'prompt_leak' || f === 'sensitive_request')
  if (findings.length) return null
  return { summary, recommendations }
}

export type AnalystResult = { status: 'ok' | 'skipped' | 'exists' | 'empty' | 'disabled' | 'budget' | 'error' | 'refused' | 'blocked' }

/** Write the summary for `day` (default: yesterday WIB). `force` replaces an existing one. */
export async function runDailySummary(ctx: ServiceCtx, input: { workspaceId: string, day?: string, requestedBy?: string | null, force?: boolean }): Promise<AnalystResult> {
  const cfg = ctx.config.ai
  const day = input.day ?? wibDay(new Date(), 1)
  const prep = await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    const [existing] = await tx.select({ id: schema.dailySummaries.id }).from(schema.dailySummaries)
      .where(sql`${schema.dailySummaries.day} = ${day}`).limit(1)
    if (existing && !input.force) return { skip: 'exists' as const }
    const avail = await aiAvailability(tx, cfg)
    if (avail.state !== 'ok') return { skip: avail.state }
    const metrics = await collectDailyMetrics(tx, input.workspaceId, day)
    // Nothing happened: no model call, no cost.
    if (metrics.lead.baru === 0 && metrics.chat.percakapan_baru === 0 && metrics.lead.menang === 0 && metrics.follow_up.terkirim === 0) return { skip: 'empty' as const }
    const [w] = await tx.select({ name: schema.workspaces.name }).from(schema.workspaces).where(eq(schema.workspaces.id, input.workspaceId)).limit(1)
    return { metrics, businessName: w?.name ?? 'bisnis', spentUsd: avail.spentUsd }
  })
  if ('skip' in prep) return { status: prep.skip ?? 'skipped' }

  const release = await reserveAiRun(ctx, input.workspaceId, 'analyst', { spentUsd: prep.spentUsd })
  if (!release) return { status: 'budget' }
  try {
    return await callAnalyst(ctx, input, day, prep.metrics, prep.businessName)
  } finally {
    await release()
  }
}

async function callAnalyst(ctx: ServiceCtx, input: { workspaceId: string, requestedBy?: string | null }, day: string, metrics: DailyMetrics, businessName: string): Promise<AnalystResult> {
  const cfg = ctx.config.ai
  const started = Date.now()
  let row: Partial<typeof schema.aiRuns.$inferInsert> & { status: typeof schema.aiRuns.$inferInsert['status'] }
  let result: AnalystOutput | null = null
  try {
    const res = await anthropic(cfg).beta.messages.parse({
      model: cfg.model,
      max_tokens: 1024,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(AnalystSchema) },
      system: [{ type: 'text', text: analystSystem(businessName), cache_control: { type: 'ephemeral' } }],
      // Labels are workspace-defined text: escaped so none can close the data tag (SEC-ANL-1).
      messages: [{ role: 'user', content: `<metrics>${escapeData(JSON.stringify(metrics))}</metrics>\nTulis ringkasan harian untuk pemilik.` }]
    })
    const usage = usageOf(res.usage)
    const base = {
      model: res.model, inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite,
      costUsd: costUsd(res.model, usage), latencyMs: Date.now() - started, stopReason: res.stop_reason
    }
    const parsed = res.stop_reason === 'refusal' ? null : AnalystSchema.safeParse(res.parsed_output)
    if (parsed?.success) {
      result = sanitizeAnalystOutput(parsed.data)
      row = result ? { ...base, status: 'ok', output: { ...result } } : { ...base, status: 'blocked', error: 'guardrail' }
    } else {
      row = { ...base, status: res.stop_reason === 'refusal' ? 'refused' : 'error', error: res.stop_reason === 'refusal' ? 'refusal' : 'invalid_output' }
    }
  } catch (err) {
    if (!(err instanceof Anthropic.APIError) && !(err instanceof Error)) throw err
    ctx.log.warn({ err: errorLabel(err) }, 'ai analyst failed')
    row = { status: 'error', error: errorLabel(err), latencyMs: Date.now() - started, model: cfg.model }
  }

  await inWorkspace(ctx.db, input.workspaceId, async (tx) => {
    const [run] = await tx.insert(schema.aiRuns).values({
      ...row, workspaceId: input.workspaceId, agent: 'analyst', requestedBy: input.requestedBy ?? null, promptVersion: ANALYST_VERSION
    }).returning({ id: schema.aiRuns.id })
    if (!result) return
    await tx.insert(schema.dailySummaries).values({
      workspaceId: input.workspaceId, day, summary: result.summary, recommendations: result.recommendations, metrics, runId: run!.id
    }).onConflictDoUpdate({
      target: [schema.dailySummaries.workspaceId, schema.dailySummaries.day],
      set: { summary: result.summary, recommendations: result.recommendations, metrics, runId: run!.id, createdAt: new Date() }
    })
  })
  return { status: row.status as AnalystResult['status'] }
}

/**
 * Worker job at 07:00 WIB: fans out one AI job per workspace. The job id holds the WIB day, so a
 * second scheduler tick or a restarted worker never queues the same summary twice (SEC-ANL-4).
 */
export async function queueDailySummaries(ctx: ServiceCtx, now = new Date()) {
  const day = wibDay(now, 1)
  const workspaces = await ctx.db.select({ id: schema.workspaces.id }).from(schema.workspaces)
  const q = getQueue(ctx.redis, QUEUE.ai)
  for (const w of workspaces) {
    const job: AiJob = { kind: 'analyst', workspaceId: w.id, day }
    await q.add('analyst', job, { jobId: `analyst-${w.id}-${day}`, removeOnComplete: { age: 2 * 86_400 }, removeOnFail: 100, attempts: 2, backoff: { type: 'exponential', delay: 60_000 } })
  }
  return { day, workspaces: workspaces.length }
}
