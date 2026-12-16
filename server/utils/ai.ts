import { GUARD_LABEL } from '../services/ai/guardrails'
import type { GuardFinding } from '../services/ai/guardrails'

/** Public shape of a responder draft. Blocked drafts never include text. */
export function publicDraft(run: typeof schema.aiRuns.$inferSelect | undefined) {
  if (!run || run.usedAt || run.dismissedAt) return null
  const out = (run.output ?? {}) as { reply?: string | null, findings?: GuardFinding[], handoffReason?: string | null }
  return {
    runId: run.id,
    status: run.status,
    reply: run.status === 'blocked' ? null : out.reply ?? null,
    confidence: run.confidence,
    handoff: run.handoff,
    handoffReason: out.handoffReason ?? null,
    findings: (out.findings ?? []).map(f => GUARD_LABEL[f] ?? f),
    error: run.error,
    createdAt: run.createdAt
  }
}
