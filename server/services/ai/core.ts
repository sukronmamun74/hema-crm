import Anthropic from '@anthropic-ai/sdk'
import { and, eq, gte, sql } from 'drizzle-orm'
import * as schema from '../../db/schema'
import type { AiConfig, AppTx, ServiceCtx } from '../context'
import { inWorkspace } from '../context'
import { publish } from '../events'
import { reportMessage } from '../monitoring'
import type { TokenUsage } from './pricing'

let client: Anthropic | undefined
let clientKey = ''

/** One SDK client per process; the SDK retries 429/5xx itself (2 retries). */
export function anthropic(cfg: AiConfig) {
  if (!client || clientKey !== cfg.apiKey) {
    client = new Anthropic({ apiKey: cfg.apiKey, timeout: 60_000, maxRetries: 2 })
    clientKey = cfg.apiKey
  }
  return client
}

/** Server-side refusal fallback: the API retries a declined request on a suitable model. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

const WIB_OFFSET_MS = 7 * 3_600_000
export function monthStartWib(now = new Date()) {
  const local = new Date(now.getTime() + WIB_OFFSET_MS)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - WIB_OFFSET_MS)
}

export async function monthSpendUsd(tx: AppTx) {
  const [row] = await tx.select({ usd: sql<string>`coalesce(sum(${schema.aiRuns.costUsd}), 0)` })
    .from(schema.aiRuns).where(gte(schema.aiRuns.createdAt, monthStartWib()))
  return Number(row?.usd ?? 0)
}

export type AiAvailability = { state: 'ok' | 'disabled' | 'budget', spentUsd: number, budgetUsd: number }

/** FR-AI-10: no key → disabled; spend ≥ budget → stopped until next month. */
export async function aiAvailability(tx: AppTx, cfg: AiConfig): Promise<AiAvailability> {
  const spentUsd = await monthSpendUsd(tx)
  const budgetUsd = cfg.monthlyBudgetUsd
  if (!cfg.apiKey) return { state: 'disabled', spentUsd, budgetUsd }
  if (budgetUsd > 0 && spentUsd >= budgetUsd) return { state: 'budget', spentUsd, budgetUsd }
  return { state: 'ok', spentUsd, budgetUsd }
}

export function usageOf(u: { input_tokens: number, output_tokens: number, cache_read_input_tokens?: number | null, cache_creation_input_tokens?: number | null }): TokenUsage {
  return { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }
}

/** Short, non-sensitive error label for ai_runs.error (never the request body). */
export function errorLabel(err: unknown) {
  if (err instanceof Anthropic.RateLimitError) return 'rate_limited'
  if (err instanceof Anthropic.AuthenticationError) return 'auth_failed'
  if (err instanceof Anthropic.BadRequestError) return 'bad_request'
  if (err instanceof Anthropic.APIConnectionTimeoutError) return 'timeout'
  if (err instanceof Anthropic.APIConnectionError) return 'connection'
  if (err instanceof Anthropic.APIError) return `api_${err.status ?? 'error'}`
  return 'internal'
}

/** Escape text placed inside our XML-ish data tags so it can't close them (FR-AI-03). */
export function escapeData(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export async function lastAiRun(tx: AppTx, conversationId: string) {
  const [row] = await tx.select().from(schema.aiRuns)
    .where(and(eq(schema.aiRuns.conversationId, conversationId), eq(schema.aiRuns.agent, 'responder')))
    .orderBy(sql`${schema.aiRuns.createdAt} desc`).limit(1)
  return row
}

export const BUDGET_WARN_RATIO = 0.8

/**
 * FR-AI-10: tell managers once per month when spend passes 80% of the budget. A Valkey key
 * makes it one warning per workspace per month even with many workers.
 */
export async function warnBudgetOnce(ctx: Pick<ServiceCtx, 'db' | 'redis' | 'config'>, workspaceId: string) {
  const budget = ctx.config.ai.monthlyBudgetUsd
  if (!(budget > 0)) return false
  const spent = await inWorkspace(ctx.db, workspaceId, tx => monthSpendUsd(tx))
  if (spent < budget * BUDGET_WARN_RATIO) return false
  const month = monthStartWib().toISOString().slice(0, 7)
  const first = await ctx.redis.set(`ai:budget-warn:${workspaceId}:${month}`, '1', 'EX', 40 * 86_400, 'NX')
  if (!first) return false
  await inWorkspace(ctx.db, workspaceId, tx => tx.insert(schema.activities).values({
    workspaceId, actorType: 'system', verb: 'ai.budget_warning', objectType: 'workspace', objectId: workspaceId,
    meta: { spentUsd: Math.round(spent * 100) / 100, budgetUsd: budget, ratio: Math.round((spent / budget) * 100) / 100 }
  }))
  await publish(ctx.redis, { type: 'ai.budget', workspaceId })
  // Also an alert in Sentry/GlitchTip, so the owner hears about it outside the app.
  reportMessage(`AI budget at ${Math.round((spent / budget) * 100)}% of US$${budget} this month`, 'warning', { alert: 'ai_budget' })
  return true
}

/**
 * Rough upper-bound cost of one run per kind (USD). Held while a run is in flight so that many
 * concurrent runs cannot all pass the budget check and overshoot it together.
 */
export const RESERVE_USD = { draft: 0.25, auto: 1.0, followup: 0.10, intake: 0.10, analyst: 0.10 } as const
export type ReserveKind = keyof typeof RESERVE_USD
/** A reservation is dropped by itself after this long, so a crashed worker cannot hold budget. */
export const RESERVE_TTL_MS = 10 * 60_000
/** Share of the monthly budget that public webchat traffic may use (anonymous visitors). */
export const WEBCHAT_BUDGET_SHARE = 0.3

/** True when a run of this kind cannot fit the monthly (or webchat) budget even with no other run in flight. */
export function budgetExhausted(limitUsd: number, kind: keyof typeof RESERVE_USD, spentUsd: number, webchatSpentUsd?: number) {
  if (limitUsd <= 0) return false
  const need = RESERVE_USD[kind]
  if (spentUsd + need > limitUsd) return true
  return webchatSpentUsd !== undefined && webchatSpentUsd + need > limitUsd * WEBCHAT_BUDGET_SHARE
}

// Members are "<id>:<microUsd>" scored by expiry time; the sum and the add happen atomically.
const RESERVE_LUA = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
local sum = 0
for _, m in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
  sum = sum + (tonumber(string.match(m, ':(%d+)$')) or 0)
end
local amt = tonumber(ARGV[3])
if sum + amt > tonumber(ARGV[4]) then return -1 end
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[5])
redis.call('PEXPIRE', KEYS[1], ARGV[6])
return sum + amt`

export function reserveKey(workspaceId: string, scope = 'all') {
  return `ai:reserved:${workspaceId}:${scope}:${monthStartWib().toISOString().slice(0, 7)}`
}

/**
 * Reserve budget for one run. Returns a release function, or null when spent + in-flight
 * reservations + this run would pass `limitUsd` (the caller then treats it as 'budget').
 * With no budget configured (≤ 0) nothing is reserved.
 */
export async function reserveBudget(redis: ServiceCtx['redis'], key: string, input: { spentUsd: number, limitUsd: number, kind: ReserveKind, now?: number }): Promise<(() => Promise<void>) | null> {
  if (!(input.limitUsd > 0)) return async () => {}
  const now = input.now ?? Date.now()
  const micro = Math.round(RESERVE_USD[input.kind] * 1e6)
  const headroom = Math.max(0, Math.floor((input.limitUsd - input.spentUsd) * 1e6))
  const member = `${crypto.randomUUID()}:${micro}`
  const res = Number(await redis.eval(RESERVE_LUA, 1, key, String(now), String(now + RESERVE_TTL_MS), String(micro), String(headroom), member, String(RESERVE_TTL_MS + 60_000)))
  if (res < 0) return null
  let released = false
  return async () => {
    if (released) return
    released = true
    await redis.zrem(key, member).catch(() => {})
  }
}

/** Reserve against the workspace budget (and the webchat share when `webchatSpentUsd` is given). */
export async function reserveAiRun(ctx: Pick<ServiceCtx, 'redis' | 'config'>, workspaceId: string, kind: ReserveKind, spend: { spentUsd: number, webchatSpentUsd?: number }) {
  const budget = ctx.config.ai.monthlyBudgetUsd
  const main = await reserveBudget(ctx.redis, reserveKey(workspaceId), { spentUsd: spend.spentUsd, limitUsd: budget, kind })
  if (!main) return null
  if (spend.webchatSpentUsd === undefined || !(budget > 0)) return main
  const web = await reserveBudget(ctx.redis, reserveKey(workspaceId, 'webchat'), { spentUsd: spend.webchatSpentUsd, limitUsd: budget * WEBCHAT_BUDGET_SHARE, kind })
  if (!web) {
    await main()
    return null
  }
  return async () => {
    await Promise.all([main(), web()])
  }
}

/** This month's AI spend on conversations from webchat channels. */
export async function monthWebchatSpendUsd(tx: AppTx) {
  const [row] = await tx.select({ usd: sql<string>`coalesce(sum(${schema.aiRuns.costUsd}), 0)` })
    .from(schema.aiRuns)
    .innerJoin(schema.conversations, eq(schema.conversations.id, schema.aiRuns.conversationId))
    .where(and(gte(schema.aiRuns.createdAt, monthStartWib()), eq(schema.conversations.channel, 'webchat')))
  return Number(row?.usd ?? 0)
}
