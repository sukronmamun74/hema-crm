import { and, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { User } from '#auth-utils'
import type { ScheduledTask } from '../services/followup'
import { followupJobId, scheduleForStage } from '../services/followup'
import { QUEUE, getQueue } from '../services/queues'
import { emitWebhook, leadPayload } from '../services/webhooks'

type LeadRow = typeof schema.leads.$inferSelect

/** Conversations an agent can see for a contact: assigned to them or unassigned. */
// Correlated subqueries reference the outer table explicitly: Drizzle prints bare column names
// for single-table selects, and a bare "contact_id" would bind to the subquery's own table.
function agentConversationExists(user: User, contactId: SQL) {
  return exists(sql`(select 1 from ${schema.conversations} c where c.contact_id = ${contactId} and (c.assignee_id = ${user.id} or c.assignee_id is null))`)
}

/**
 * Lead visibility (SEC-AZ-2 applied to leads): supervisors, admins, owners and viewers see all;
 * agents see leads they own, unowned leads, and leads of contacts whose conversation they handle.
 */
export function leadScope(user: User): SQL | undefined {
  if (can(user.role, 'leads:view_all')) return undefined
  return or(
    eq(schema.leads.ownerId, user.id),
    isNull(schema.leads.ownerId),
    agentConversationExists(user, sql`${schema.leads}.contact_id`)
  )
}

export function contactScope(user: User): SQL | undefined {
  if (can(user.role, 'leads:view_all')) return undefined
  return or(
    agentConversationExists(user, sql`${schema.contacts}.id`),
    exists(sql`(select 1 from ${schema.leads} l where l.contact_id = ${schema.contacts}.id and l.deleted_at is null and (l.owner_id = ${user.id} or l.owner_id is null))`)
  )
}

/** Load a lead the user may see, else 404 (no existence oracle). */
export async function loadLead(tx: Tx, user: User, id: string) {
  const [row] = await tx.select().from(schema.leads)
    .where(and(eq(schema.leads.id, id), isNull(schema.leads.deletedAt), leadScope(user))).limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Lead tidak ditemukan' })
  return row
}

export async function loadContact(tx: Tx, user: User, id: string) {
  const [row] = await tx.select().from(schema.contacts)
    .where(and(eq(schema.contacts.id, id), isNull(schema.contacts.deletedAt), contactScope(user))).limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Kontak tidak ditemukan' })
  return row
}

/** The assignee must be an active member of the same workspace (SEC-LEAD-1). */
export async function assertActiveMember(tx: Tx, workspaceId: string, userId: string) {
  const [m] = await tx.select({ id: schema.users.id }).from(schema.users).where(and(
    eq(schema.users.id, userId), eq(schema.users.workspaceId, workspaceId), eq(schema.users.active, true)
  )).limit(1)
  if (!m) throw createError({ statusCode: 422, statusMessage: 'Anggota tidak ditemukan' })
}

export interface StageMoveResult { lead: LeadRow, scheduled: ScheduledTask[], cancelled: ScheduledTask[] }

/**
 * Move a lead to another stage of its own pipeline (FR-LEAD-03): records the time spent in the
 * previous stage, closes the lead on won/lost, cancels pending automatic follow-ups and schedules
 * the new stage's rules. Queue work is returned so the caller can do it after commit.
 */
export async function moveLeadStage(tx: Tx, user: User, lead: LeadRow, stageId: string, lostReason?: string): Promise<StageMoveResult> {
  if (stageId === lead.stageId) return { lead, scheduled: [], cancelled: [] }
  const [stage] = await tx.select().from(schema.stages)
    .where(and(eq(schema.stages.id, stageId), eq(schema.stages.pipelineId, lead.pipelineId))).limit(1)
  if (!stage) throw createError({ statusCode: 422, statusMessage: 'Tahap tidak ada di pipeline lead ini' })
  if (stage.kind === 'lost' && !lostReason) throw createError({ statusCode: 422, statusMessage: 'Alasan gagal wajib diisi' })

  const now = new Date()
  const closed = stage.kind !== 'open'
  const [updated] = await tx.update(schema.leads).set({
    stageId: stage.id,
    stageEnteredAt: now,
    status: stage.kind,
    lostReason: stage.kind === 'lost' ? lostReason : null,
    closedAt: closed ? now : null,
    updatedAt: now
  }).where(eq(schema.leads.id, lead.id)).returning()

  await tx.insert(schema.activities).values({
    workspaceId: lead.workspaceId, actorType: 'user', actorId: user.id, verb: 'lead.stage_changed', objectType: 'lead', objectId: lead.id,
    meta: { from: lead.stageId, to: stage.id, kind: stage.kind, durationMs: now.getTime() - lead.stageEnteredAt.getTime(), ...(lostReason && stage.kind === 'lost' ? { lostReason } : {}) }
  })

  await emitWebhook(tx, lead.workspaceId, 'lead.stage_changed', leadPayload(updated!, { from_stage_id: lead.stageId, lost_reason: stage.kind === 'lost' ? lostReason ?? null : null }))

  // Automatic follow-ups belong to the stage that scheduled them.
  const cancelled = await tx.update(schema.followupTasks)
    .set({ status: 'cancelled', cancelReason: closed ? `lead_${stage.kind}` : 'stage_changed' })
    .where(and(eq(schema.followupTasks.leadId, lead.id), eq(schema.followupTasks.status, 'scheduled'), eq(schema.followupTasks.kind, 'auto')))
    .returning({ id: schema.followupTasks.id, dueAt: schema.followupTasks.dueAt })

  const scheduled = closed ? [] : await scheduleForStage(tx, updated!)
  return { lead: updated!, scheduled, cancelled }
}

/** Drop delayed jobs of cancelled tasks; best effort since the worker re-checks status. */
export async function dropFollowupJobs(tasks: ScheduledTask[]) {
  if (!tasks.length) return
  const q = getQueue(useServices().redis, QUEUE.followup)
  for (const t of tasks) await q.remove(followupJobId(t)).catch(() => {})
}

export async function leadsByIds(tx: Tx, user: User, ids: string[]) {
  return tx.select().from(schema.leads)
    .where(and(inArray(schema.leads.id, ids), isNull(schema.leads.deletedAt), leadScope(user)))
}
