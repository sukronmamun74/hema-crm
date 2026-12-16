import { and, eq, isNotNull, ne } from 'drizzle-orm'
import { followupCreateSchema } from '#shared/schemas/crm'
import { enqueueFollowups, intoSendWindow } from '../../services/followup'
import { publish } from '../../services/events'

// FR-FUP-05: manual follow-up — a reminder for the CS, or an automatic message.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:edit')
  const body = await readValidatedBody(event, followupCreateSchema.parse)
  const due = new Date(body.dueAt)
  if (due.getTime() < Date.now() - 60_000) throw createError({ statusCode: 422, statusMessage: 'Waktu sudah lewat' })
  if (due.getTime() > Date.now() + 365 * 86_400_000) throw createError({ statusCode: 422, statusMessage: 'Maksimal 1 tahun ke depan' })

  const task = await withWorkspace(user.workspaceId, async (tx) => {
    const lead = await loadLead(tx, user, body.leadId)
    if (lead.status !== 'open') throw createError({ statusCode: 422, statusMessage: 'Lead sudah ditutup' })
    // An automatic message goes out in the customer's chat: an agent may not schedule one into a
    // conversation another agent handles (SEC-AZ-2), unless they own the lead.
    if (body.kind === 'auto' && !can(user.role, 'inbox:view_all') && lead.ownerId !== user.id) {
      const [taken] = await tx.select({ id: schema.conversations.id }).from(schema.conversations).where(and(
        eq(schema.conversations.contactId, lead.contactId),
        eq(schema.conversations.status, 'open'),
        isNotNull(schema.conversations.assigneeId),
        ne(schema.conversations.assigneeId, user.id)
      )).limit(1)
      if (taken) throw createError({ statusCode: 403, statusMessage: 'Percakapan pelanggan ini ditangani CS lain' })
    }
    const [t] = await tx.insert(schema.followupTasks).values({
      workspaceId: user.workspaceId,
      leadId: lead.id,
      contactId: lead.contactId,
      kind: body.kind,
      // Automatic messages only go out 08:00–20:00 WIB.
      dueAt: body.kind === 'auto' ? intoSendWindow(due) : due,
      message: body.message ?? null,
      note: body.note ?? null,
      createdBy: user.id,
      assigneeId: lead.ownerId ?? user.id
    }).returning()
    await tx.insert(schema.activities).values({ workspaceId: user.workspaceId, actorType: 'user', actorId: user.id, verb: 'followup.created', objectType: 'lead', objectId: lead.id, meta: { taskId: t!.id, kind: body.kind } })
    return t!
  })
  const services = useServices()
  if (task.kind === 'auto') await enqueueFollowups(services, user.workspaceId, [{ id: task.id, dueAt: task.dueAt }])
  await publish(services.redis, { type: 'followup.updated', workspaceId: user.workspaceId, leadId: task.leadId ?? undefined })
  setResponseStatus(event, 201)
  return task
})
