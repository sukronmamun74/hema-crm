import { eq } from 'drizzle-orm'
import { leadUpdateSchema } from '#shared/schemas/crm'
import { enqueueFollowups } from '../../services/followup'
import { publish } from '../../services/events'

const FIELD_VERBS = ['title', 'product', 'valueIdr', 'score', 'tags', 'expectedCloseAt'] as const

// FR-LEAD-03/04/05: move stage, edit fields, (re)assign owner.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:edit')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, leadUpdateSchema.parse)

  // Agents may claim an unowned lead for themselves; anything else needs leads:bulk (supervisor+).
  if (body.ownerId !== undefined && !can(user.role, 'leads:bulk') && body.ownerId !== user.id) {
    throw createError({ statusCode: 403, statusMessage: 'Kamu tidak bisa memindahkan lead ke orang lain' })
  }

  const result = await withWorkspace(user.workspaceId, async (tx) => {
    let lead = await loadLead(tx, user, id)
    if (body.ownerId !== undefined && !can(user.role, 'leads:bulk') && lead.ownerId && lead.ownerId !== user.id) {
      throw createError({ statusCode: 403, statusMessage: 'Lead ini sudah dipegang orang lain' })
    }
    if (body.ownerId) await assertActiveMember(tx, user.workspaceId, body.ownerId)

    const patch: Partial<typeof schema.leads.$inferInsert> = {}
    for (const k of FIELD_VERBS) {
      if (body[k] === undefined) continue
      if (k === 'expectedCloseAt') patch.expectedCloseAt = body.expectedCloseAt ? new Date(body.expectedCloseAt) : null
      else (patch as Record<string, unknown>)[k] = body[k]
    }
    if (body.ownerId !== undefined) patch.ownerId = body.ownerId
    // A score set by a person wins over the Intake Agent from now on (FR-LEAD-05).
    if (body.score !== undefined && body.score !== lead.score) patch.scoreReasons = { source: 'manual', by: user.id }
    if (Object.keys(patch).length) {
      [lead] = await tx.update(schema.leads).set({ ...patch, updatedAt: new Date() }).where(eq(schema.leads.id, lead.id)).returning() as [typeof lead]
      const changed = Object.keys(patch)
      await tx.insert(schema.activities).values({
        workspaceId: user.workspaceId, actorType: 'user', actorId: user.id,
        verb: body.ownerId !== undefined && changed.length === 1 ? 'lead.assigned' : 'lead.updated',
        objectType: 'lead', objectId: lead.id,
        meta: body.ownerId !== undefined ? { fields: changed, ownerId: body.ownerId } : { fields: changed }
      })
    }
    if (body.stageId) {
      const moved = await moveLeadStage(tx, user, lead, body.stageId, body.lostReason)
      return moved
    }
    return { lead, scheduled: [], cancelled: [] }
  })

  if (body.ownerId !== undefined) {
    await audit(event, { action: 'lead.assigned', targetType: 'lead', targetId: id, meta: { ownerId: body.ownerId } })
  }
  await dropFollowupJobs(result.cancelled)
  const services = useServices()
  await enqueueFollowups(services, user.workspaceId, result.scheduled)
  await publish(services.redis, { type: 'lead.updated', workspaceId: user.workspaceId, leadId: id })
  return result.lead
})
