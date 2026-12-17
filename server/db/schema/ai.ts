// AI layer (FR-AI-01, 09, 11). Both tables are under RLS (migration 0008).
import { boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, real, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, updatedAt } from './_shared'
import { users, workspaces } from './tenancy'
import { conversations, leads } from './crm'

const ws = () => uuid('workspace_id').notNull().references(() => workspaces.id)

/**
 * Knowledge base article. A generated `search` tsvector column (title weighted A, body B) and
 * its GIN index are added in SQL (migration 0008) because Drizzle can't express them.
 */
export const kbArticles = pgTable('kb_articles', {
  id: id(),
  workspaceId: ws(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category'),
  active: boolean('active').notNull().default(true),
  updatedBy: uuid('updated_by').references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [index('kb_articles_ws_idx').on(t.workspaceId, t.active)])

export const aiAgentEnum = pgEnum('ai_agent', ['responder', 'intake', 'followup', 'analyst'])
export const aiRunStatusEnum = pgEnum('ai_run_status', ['ok', 'handoff', 'blocked', 'refused', 'error', 'budget', 'disabled'])

/** One model call (or a skipped one) with its cost (FR-AI-09). Never stores the prompt. */
export const aiRuns = pgTable('ai_runs', {
  id: id(),
  workspaceId: ws(),
  agent: aiAgentEnum('agent').notNull(),
  status: aiRunStatusEnum('status').notNull(),
  conversationId: uuid('conversation_id').references(() => conversations.id),
  leadId: uuid('lead_id').references(() => leads.id),
  requestedBy: uuid('requested_by').references(() => users.id),
  model: text('model'),
  promptVersion: text('prompt_version').notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
  cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
  costUsd: numeric('cost_usd', { precision: 12, scale: 6, mode: 'number' }).notNull().default(0),
  latencyMs: integer('latency_ms'),
  stopReason: text('stop_reason'),
  confidence: real('confidence'),
  handoff: boolean('handoff').notNull().default(false),
  /** Draft text / intake result; guardrail findings. */
  output: jsonb('output').$type<Record<string, unknown>>(),
  error: text('error'),
  /** Draft lifecycle for FR-RPT-09: used by the CS (and whether it was edited) or dismissed. */
  usedAt: timestamp('used_at', { withTimezone: true }),
  edited: boolean('edited'),
  dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
  createdAt: createdAt()
}, t => [
  index('ai_runs_ws_created_idx').on(t.workspaceId, t.createdAt),
  index('ai_runs_conv_idx').on(t.conversationId, t.createdAt)
])

/**
 * Analyst Agent output (FR-AI-08, FR-RPT-14): one summary per workspace per WIB day, written from
 * aggregate metrics only (no names, numbers or message text ever reach the model). Under RLS.
 */
export const dailySummaries = pgTable('daily_summaries', {
  id: id(),
  workspaceId: ws(),
  /** The WIB calendar day the metrics describe (yesterday, when run at 07:00). */
  day: date('day', { mode: 'string' }).notNull(),
  summary: text('summary').notNull(),
  recommendations: jsonb('recommendations').$type<string[]>().notNull(),
  /** The aggregate input exactly as sent to the model, so the owner can check the claims. */
  metrics: jsonb('metrics').$type<Record<string, unknown>>().notNull(),
  runId: uuid('run_id').references(() => aiRuns.id),
  createdAt: createdAt()
}, t => [uniqueIndex('daily_summaries_ws_day_uq').on(t.workspaceId, t.day)])
