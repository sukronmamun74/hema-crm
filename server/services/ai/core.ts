import Anthropic from '@anthropic-ai/sdk'
import { and, eq, gte, sql } from 'drizzle-orm'
import * as schema from '../../db/schema'
import type { AiConfig, AppTx, ServiceCtx } from '../context'
import { inWorkspace } from '../context'
import { publish } from '../events'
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
  return true
}
