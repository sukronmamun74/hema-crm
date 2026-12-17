import { emitWebhook, leadPayload } from './webhooks'
import { and, asc, desc, eq } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { AppTx } from './context'
import type { ScheduledTask } from './followup'
import { scheduleForStage } from './followup'

const REPEAT_AFTER_MS = 7 * 24 * 60 * 60 * 1000

export interface LeadSource {
  channel: string
  referral?: Record<string, string> | null
  utm?: Record<string, string> | null
  form?: string
  /** Ad attribution (FR-RPT-10): from Lead Ads, or a Click-to-WhatsApp / Messenger ad referral. */
  ads?: { campaignId?: string | null, campaignName?: string | null, adsetId?: string | null, adId?: string | null, adName?: string | null, formId?: string | null } | null
}

/** Ad attribution from a CTWA (WhatsApp) or Messenger/Instagram ad referral. */
export function adsFromReferral(ref: Record<string, string> | null | undefined): LeadSource['ads'] {
  if (!ref) return null
  if (ref.source_type === 'ad' && ref.source_id) return { adId: ref.source_id, adName: ref.headline ?? null }
  if (ref.ad_id) return { adId: ref.ad_id }
  return null
}

/**
 * Auto-create a lead for a contact (FR-LEAD-01) unless one is open, or one was closed less
 * than 7 days ago (FR-LEAD-07). Returns follow-up tasks to enqueue after commit.
 */
export async function ensureLead(tx: AppTx, input: { workspaceId: string, contactId: string, title?: string | null, source: LeadSource, ownerId?: string | null, scheduleFollowups?: boolean }) {
  const [last] = await tx.select().from(schema.leads)
    .where(eq(schema.leads.contactId, input.contactId))
    .orderBy(desc(schema.leads.createdAt)).limit(1)
  if (last && (last.status === 'open' || (last.closedAt && Date.now() - last.closedAt.getTime() < REPEAT_AFTER_MS))) {
    return { lead: last, created: false, tasks: [] as ScheduledTask[] }
  }
  const [pipeline] = await tx.select().from(schema.pipelines)
    .where(eq(schema.pipelines.isDefault, true)).limit(1)
  if (!pipeline) return { lead: null, created: false, tasks: [] as ScheduledTask[] }
  const [stage] = await tx.select().from(schema.stages)
    .where(and(eq(schema.stages.pipelineId, pipeline.id), eq(schema.stages.kind, 'open')))
    .orderBy(asc(schema.stages.position)).limit(1)
  if (!stage) return { lead: null, created: false, tasks: [] as ScheduledTask[] }
  const [lead] = await tx.insert(schema.leads).values({
    workspaceId: input.workspaceId,
    contactId: input.contactId,
    pipelineId: pipeline.id,
    stageId: stage.id,
    ownerId: input.ownerId ?? null,
    title: input.title ?? null,
    source: input.source
  }).returning()
  await tx.insert(schema.activities).values({
    workspaceId: input.workspaceId, actorType: 'system', verb: 'lead.created', objectType: 'lead', objectId: lead!.id,
    meta: { channel: input.source.channel, stageId: stage.id }
  })
  await emitWebhook(tx, input.workspaceId, 'lead.created', leadPayload(lead!))
  const tasks = input.scheduleFollowups === false ? [] : await scheduleForStage(tx, { ...lead!, ownerId: lead!.ownerId })
  return { lead: lead!, created: true, tasks }
}
