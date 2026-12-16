import { inArray, sql } from 'drizzle-orm'
import { leadBulkSchema } from '#shared/schemas/crm'
import { enqueueFollowups } from '../../services/followup'
import { publish } from '../../services/events'
import type { ScheduledTask } from '../../services/followup'

// FR-LEAD-06 bulk actions. SEC-LEAD-1: every ID must be visible and the counts must match.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:bulk')
  const body = await readValidatedBody(event, leadBulkSchema.parse)
  const ids = [...new Set(body.ids)]

  const result = await withWorkspace(user.workspaceId, async (tx) => {
    const rows = await leadsByIds(tx, user, ids)
    if (rows.length !== ids.length) throw createError({ statusCode: 404, statusMessage: 'Sebagian lead tidak ditemukan' })
    const scheduled: ScheduledTask[] = []
    const cancelled: ScheduledTask[] = []

    if (body.action === 'assign') {
      if (body.ownerId) await assertActiveMember(tx, user.workspaceId, body.ownerId)
      await tx.update(schema.leads).set({ ownerId: body.ownerId, updatedAt: new Date() }).where(inArray(schema.leads.id, ids))
      await tx.insert(schema.activities).values(ids.map(objectId => ({
        workspaceId: user.workspaceId, actorType: 'user' as const, actorId: user.id, verb: 'lead.assigned', objectType: 'lead', objectId, meta: { ownerId: body.ownerId, bulk: true }
      })))
    } else if (body.action === 'tag') {
      await tx.update(schema.leads).set({
        tags: sql`(select array_agg(distinct t) from unnest(array_append(${schema.leads.tags}, ${body.tag})) as t)`,
        updatedAt: new Date()
      }).where(inArray(schema.leads.id, ids))
      await tx.insert(schema.activities).values(ids.map(objectId => ({
        workspaceId: user.workspaceId, actorType: 'user' as const, actorId: user.id, verb: 'lead.tagged', objectType: 'lead', objectId, meta: { tag: body.tag, bulk: true }
      })))
    } else {
      // moveLeadStage checks the stage belongs to each lead's own pipeline.
      for (const lead of rows) {
        const r = await moveLeadStage(tx, user, lead, body.stageId, body.lostReason)
        scheduled.push(...r.scheduled)
        cancelled.push(...r.cancelled)
      }
    }
    return { scheduled, cancelled, count: rows.length }
  })

  await dropFollowupJobs(result.cancelled)
  const services = useServices()
  await enqueueFollowups(services, user.workspaceId, result.scheduled)
  for (const leadId of ids) await publish(services.redis, { type: 'lead.updated', workspaceId: user.workspaceId, leadId })
  await audit(event, { action: `lead.bulk_${body.action}`, targetType: 'lead', meta: { count: result.count } })
  return { updated: result.count }
})
