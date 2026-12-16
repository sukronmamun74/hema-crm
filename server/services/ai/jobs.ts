import type { ServiceCtx } from '../context'
import { QUEUE, getQueue } from '../queues'
import type { AiJob } from '../queues'
import { scoreLead } from './intake'
import { draftReply } from './responder'

// A burst of customer messages yields one draft: the job id is per conversation and the job
// waits a few seconds; while it is waiting, further adds with the same id are ignored.
const DRAFT_DELAY_MS = 4000
// Score after the first few messages have arrived, not on the very first "halo".
const INTAKE_DELAY_MS = 90_000

// SEC-AI-5: automatic AI calls per conversation (one contact) per hour. Beyond this the CS
// still answers normally; the "Draf AI" button has its own per-user limit.
export const AUTO_DRAFTS_PER_HOUR = 20
const INTAKES_PER_HOUR = 3
// Many numbers together: a ceiling for the whole workspace (litar N-1).
export const WORKSPACE_AI_PER_HOUR = 300

/** Fixed-window counter in Valkey; returns false once the window is used up. */
export async function withinAiQuota(redis: ServiceCtx['redis'], key: string, limit: number, windowSec = 3600) {
  const k = `rl:ai:${key}`
  const n = await redis.incr(k)
  if (n === 1) await redis.expire(k, windowSec)
  return n <= limit
}

export async function enqueueAi(ctx: Pick<ServiceCtx, 'redis'>, job: AiJob) {
  const ok = job.kind === 'draft'
    ? await withinAiQuota(ctx.redis, `draft:${job.conversationId}`, AUTO_DRAFTS_PER_HOUR)
    : await withinAiQuota(ctx.redis, `intake:${job.leadId}`, INTAKES_PER_HOUR)
  if (!ok || !(await withinAiQuota(ctx.redis, `ws:${job.workspaceId}`, WORKSPACE_AI_PER_HOUR))) return false
  const q = getQueue(ctx.redis, QUEUE.ai)
  const jobId = job.kind === 'draft' ? `draft-${job.conversationId}` : `intake-${job.leadId}`
  await q.add(job.kind, job, { jobId, delay: job.kind === 'draft' ? DRAFT_DELAY_MS : INTAKE_DELAY_MS, removeOnComplete: true, removeOnFail: 100, attempts: 1 })
  return true
}

export async function runAiJob(ctx: ServiceCtx, job: AiJob) {
  if (job.kind === 'draft') return draftReply(ctx, { workspaceId: job.workspaceId, conversationId: job.conversationId })
  return scoreLead(ctx, { workspaceId: job.workspaceId, leadId: job.leadId })
}
