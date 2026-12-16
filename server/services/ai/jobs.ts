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

export async function enqueueAi(ctx: Pick<ServiceCtx, 'redis'>, job: AiJob) {
  const q = getQueue(ctx.redis, QUEUE.ai)
  const jobId = job.kind === 'draft' ? `draft-${job.conversationId}` : `intake-${job.leadId}`
  await q.add(job.kind, job, { jobId, delay: job.kind === 'draft' ? DRAFT_DELAY_MS : INTAKE_DELAY_MS, removeOnComplete: true, removeOnFail: 100, attempts: 1 })
}

export async function runAiJob(ctx: ServiceCtx, job: AiJob) {
  if (job.kind === 'draft') return draftReply(ctx, { workspaceId: job.workspaceId, conversationId: job.conversationId })
  return scoreLead(ctx, { workspaceId: job.workspaceId, leadId: job.leadId })
}
