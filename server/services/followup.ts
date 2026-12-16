import { and, desc, eq, gt, inArray } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { AppTx, ServiceCtx } from './context'
import { inWorkspace } from './context'
import { publish } from './events'
import { QUEUE, getQueue } from './queues'
import type { FollowupJob } from './queues'
import { createOutboundMessage, enqueueOutbound } from './outbound'
import { canSendFreeText, fillVariables, supportsTemplates } from './window'
import { personalizeFollowup } from './ai/followup-agent'

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000
export const SEND_START_HOUR = 8
export const SEND_END_HOUR = 20

/** Move a time into the 08:00–20:00 WIB sending window (FR-FUP-01). */
export function intoSendWindow(at: Date): Date {
  const local = new Date(at.getTime() + WIB_OFFSET_MS)
  const h = local.getUTCHours()
  if (h >= SEND_START_HOUR && h < SEND_END_HOUR) return at
  const next = new Date(local)
  if (h >= SEND_END_HOUR) next.setUTCDate(next.getUTCDate() + 1)
  next.setUTCHours(SEND_START_HOUR, 0, 0, 0)
  return new Date(next.getTime() - WIB_OFFSET_MS)
}

export interface ScheduledTask { id: string, dueAt: Date }

type Rule = typeof schema.followupRules.$inferSelect
export interface StepConfig { delayMinutes: number, message: string, templateId: string | null, aiPersonal: boolean }

/** Step n of a rule: 0 is the rule's own columns, n ≥ 1 is extra_steps[n-1] (FR-FUP-04). */
export function stepOf(rule: Pick<Rule, 'delayMinutes' | 'message' | 'templateId' | 'aiPersonal' | 'extraSteps'>, n: number): StepConfig | null {
  if (n === 0) return { delayMinutes: rule.delayMinutes, message: rule.message, templateId: rule.templateId, aiPersonal: rule.aiPersonal }
  const s = rule.extraSteps[n - 1]
  return s ? { delayMinutes: s.delayMinutes, message: s.message, templateId: s.templateId ?? null, aiPersonal: !!s.aiPersonal } : null
}

/** Create tasks for the active rules of a stage a lead just entered (FR-FUP-02). Call enqueueFollowups after commit. */
export async function scheduleForStage(tx: AppTx, lead: { id: string, workspaceId: string, contactId: string, stageId: string, ownerId: string | null }): Promise<ScheduledTask[]> {
  const rules = await tx.select().from(schema.followupRules)
    .where(and(eq(schema.followupRules.triggerStageId, lead.stageId), eq(schema.followupRules.active, true)))
  if (!rules.length) return []
  const rows = await tx.insert(schema.followupTasks).values(rules.map(r => ({
    workspaceId: lead.workspaceId,
    leadId: lead.id,
    contactId: lead.contactId,
    ruleId: r.id,
    kind: 'auto' as const,
    dueAt: intoSendWindow(new Date(Date.now() + r.delayMinutes * 60_000)),
    message: r.message,
    assigneeId: lead.ownerId
  }))).returning({ id: schema.followupTasks.id, dueAt: schema.followupTasks.dueAt })
  return rows
}

// Unique per (task, due time) so a rescheduled task gets a new delayed job while the
// current one is still running. BullMQ ids cannot contain ':'.
export function followupJobId(t: ScheduledTask) {
  return `fup-${t.id}-${t.dueAt.getTime()}`
}

export async function enqueueFollowups(ctx: Pick<ServiceCtx, 'redis'>, workspaceId: string, tasks: ScheduledTask[]) {
  const q = getQueue(ctx.redis, QUEUE.followup)
  for (const t of tasks) {
    await q.add('run', { taskId: t.id, workspaceId } satisfies FollowupJob, {
      jobId: followupJobId(t),
      delay: Math.max(0, t.dueAt.getTime() - Date.now())
    })
  }
}

/** Cancel open tasks for a contact (opt-out) and drop their delayed jobs (SEC-CONT-5). */
export async function cancelContactFollowups(ctx: Pick<ServiceCtx, 'redis'>, tx: AppTx, contactId: string, reason: string) {
  const cancelled = await tx.update(schema.followupTasks)
    .set({ status: 'cancelled', cancelReason: reason })
    .where(and(eq(schema.followupTasks.contactId, contactId), eq(schema.followupTasks.status, 'scheduled')))
    .returning({ id: schema.followupTasks.id, dueAt: schema.followupTasks.dueAt })
  // Best effort: the worker re-checks the task status anyway.
  const q = getQueue(ctx.redis, QUEUE.followup)
  for (const t of cancelled) await q.remove(followupJobId(t)).catch(() => {})
  return cancelled.length
}

/** Execute a due task (FR-FUP-03). Re-reads all state; the job only carries IDs (SEC-FUP-1). */
export async function runFollowupTask(ctx: ServiceCtx, job: FollowupJob) {
  // Follow-up Agent first, outside the transaction (a model call can take seconds). The main
  // transaction below re-checks everything, so a stale precheck only costs one AI call.
  const pre = await inWorkspace(ctx.db, job.workspaceId, async (tx) => {
    const [task] = await tx.select().from(schema.followupTasks).where(eq(schema.followupTasks.id, job.taskId)).limit(1)
    if (!task || task.status !== 'scheduled' || task.kind !== 'auto' || !task.ruleId) return null
    const now = new Date()
    if (intoSendWindow(now).getTime() !== now.getTime()) return null // outside 08–20 WIB: it will be rescheduled
    const [rule] = await tx.select().from(schema.followupRules).where(eq(schema.followupRules.id, task.ruleId)).limit(1)
    const step = rule ? stepOf(rule, task.step) : null
    return step?.aiPersonal ? { contactId: task.contactId, leadId: task.leadId, guidance: task.message ?? step.message } : null
  })
  const aiText = pre ? await personalizeFollowup(ctx, { workspaceId: job.workspaceId, ...pre }).catch(() => null) : null

  const result = await inWorkspace(ctx.db, job.workspaceId, async (tx) => {
    const [task] = await tx.select().from(schema.followupTasks).where(eq(schema.followupTasks.id, job.taskId)).limit(1)
    if (!task || task.status !== 'scheduled') return null
    const cancel = async (reason: string) => {
      await tx.update(schema.followupTasks).set({ status: 'cancelled', cancelReason: reason }).where(eq(schema.followupTasks.id, task.id))
      return { kind: 'cancelled' as const, reason }
    }
    if (task.kind === 'reminder') return { kind: 'reminder' as const }

    const [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, task.contactId)).limit(1)
    if (!contact || contact.deletedAt || contact.anonymizedAt) return cancel('contact_gone')
    if (contact.optOutAt) return cancel('opt_out')
    if (task.leadId) {
      const [lead] = await tx.select({ status: schema.leads.status }).from(schema.leads).where(eq(schema.leads.id, task.leadId)).limit(1)
      if (!lead || lead.status !== 'open') return cancel('lead_closed')
    }
    // Any channel the contact talked to us on; the most recent conversation is used to send.
    const convs = await tx.select().from(schema.conversations)
      .where(eq(schema.conversations.contactId, contact.id))
      .orderBy(desc(schema.conversations.lastMessageAt)).limit(5)
    if (convs.length) {
      const [reply] = await tx.select({ id: schema.messages.id }).from(schema.messages).where(and(
        inArray(schema.messages.conversationId, convs.map(c => c.id)),
        eq(schema.messages.direction, 'in'),
        gt(schema.messages.createdAt, task.createdAt)
      )).limit(1)
      if (reply) return cancel('replied')
    }
    const now = new Date()
    const windowed = intoSendWindow(now)
    if (windowed.getTime() !== now.getTime()) {
      await tx.update(schema.followupTasks).set({ dueAt: windowed }).where(eq(schema.followupTasks.id, task.id))
      return { kind: 'rescheduled' as const, dueAt: windowed }
    }
    const conv = convs[0]
    if (!conv) {
      await tx.update(schema.followupTasks).set({ status: 'failed', cancelReason: 'no_conversation' }).where(eq(schema.followupTasks.id, task.id))
      return { kind: 'failed' as const }
    }

    const [rule] = task.ruleId ? await tx.select().from(schema.followupRules).where(eq(schema.followupRules.id, task.ruleId)).limit(1) : []
    const step = rule ? stepOf(rule, task.step) : null
    let template: typeof schema.messageTemplates.$inferSelect | undefined
    const windowOpen = canSendFreeText(conv.channel, conv.lastInboundAt)
    if (!windowOpen) {
      if (step?.templateId && supportsTemplates(conv.channel)) [template] = await tx.select().from(schema.messageTemplates).where(eq(schema.messageTemplates.id, step.templateId)).limit(1)
      if (!template?.approved) {
        // No approved template: turn into a reminder for the CS instead of failing silently.
        await tx.update(schema.followupTasks).set({ kind: 'reminder', note: 'Jendela 24 jam tertutup dan tidak ada template; hubungi manual.' }).where(eq(schema.followupTasks.id, task.id))
        return { kind: 'reminder' as const }
      }
    }
    const params = template ? Array.from({ length: template.variableCount }, (_, i) => (i === 0 ? (contact.name || 'Kak') : '')) : []
    const body = template
      ? template.body.replace(/\{\{(\d)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? '')
      : (aiText ?? fillVariables(task.message ?? '', { nama: contact.name }))
    const msg = await createOutboundMessage(tx, {
      workspaceId: job.workspaceId,
      conversationId: conv.id,
      senderType: 'system',
      body,
      template: template ? { name: template.name, language: template.language, params } : undefined
    })
    await tx.update(schema.followupTasks).set({ status: 'sent', sentAt: now, messageId: msg.id, attempt: task.attempt + 1 }).where(eq(schema.followupTasks.id, task.id))
    if (aiText && !template) {
      await tx.insert(schema.activities).values({ workspaceId: job.workspaceId, actorType: 'ai', verb: 'followup.personalized', objectType: 'followup_task', objectId: task.id, meta: { step: task.step } })
    }
    // Next step of the sequence; a reply before it runs cancels it (see the 'replied' check).
    const nextStep = rule?.active ? stepOf(rule, task.step + 1) : null
    const next = nextStep
      ? await tx.insert(schema.followupTasks).values({
          workspaceId: job.workspaceId,
          leadId: task.leadId,
          contactId: task.contactId,
          ruleId: task.ruleId,
          kind: 'auto',
          step: task.step + 1,
          dueAt: intoSendWindow(new Date(now.getTime() + nextStep.delayMinutes * 60_000)),
          message: nextStep.message,
          assigneeId: task.assigneeId
        }).returning({ id: schema.followupTasks.id, dueAt: schema.followupTasks.dueAt })
      : []
    return { kind: 'sent' as const, messageId: msg.id, conversationId: conv.id, assigneeId: conv.assigneeId, next }
  })

  if (result?.kind === 'sent') {
    await enqueueOutbound(ctx, job.workspaceId, result.messageId)
    if (result.next.length) await enqueueFollowups(ctx, job.workspaceId, result.next)
    await publish(ctx.redis, { type: 'message.created', workspaceId: job.workspaceId, conversationId: result.conversationId, assigneeId: result.assigneeId, messageId: result.messageId })
  }
  if (result?.kind === 'rescheduled') await enqueueFollowups(ctx, job.workspaceId, [{ id: job.taskId, dueAt: result.dueAt }])
  if (result) await publish(ctx.redis, { type: 'followup.updated', workspaceId: job.workspaceId })
  return result
}
