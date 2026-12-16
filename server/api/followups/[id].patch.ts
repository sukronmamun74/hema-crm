import { and, eq } from 'drizzle-orm'
import { followupUpdateSchema } from '#shared/schemas/crm'
import { enqueueFollowups, followupJobId, intoSendWindow } from '../../services/followup'
import { QUEUE, getQueue } from '../../services/queues'
import { publish } from '../../services/events'

// Mark done, cancel or reschedule a scheduled task.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:edit')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, followupUpdateSchema.parse)
  const F = schema.followupTasks

  const result = await withWorkspace(user.workspaceId, async (tx) => {
    const [task] = await tx.select({ t: F }).from(F).leftJoin(schema.leads, eq(schema.leads.id, F.leadId))
      .where(and(eq(F.id, id), followupScope(user))).limit(1)
    if (!task) throw createError({ statusCode: 404, statusMessage: 'Tugas tidak ditemukan' })
    const t = task.t
    if (t.status !== 'scheduled') throw createError({ statusCode: 409, statusMessage: 'Tugas ini sudah tidak aktif' })
    const note = body.note ?? t.note
    let set: Partial<typeof F.$inferInsert>
    if (body.action === 'done') set = { status: 'done', note }
    else if (body.action === 'cancel') set = { status: 'cancelled', cancelReason: 'manual', note }
    else {
      const due = new Date(body.dueAt!)
      if (due.getTime() < Date.now() - 60_000) throw createError({ statusCode: 422, statusMessage: 'Waktu sudah lewat' })
      set = { dueAt: t.kind === 'auto' ? intoSendWindow(due) : due, note }
    }
    const [updated] = await tx.update(F).set({ ...set, updatedAt: new Date() }).where(eq(F.id, id)).returning()
    if (t.leadId) {
      await tx.insert(schema.activities).values({ workspaceId: user.workspaceId, actorType: 'user', actorId: user.id, verb: `followup.${body.action === 'done' ? 'done' : body.action === 'cancel' ? 'cancelled' : 'rescheduled'}`, objectType: 'lead', objectId: t.leadId, meta: { taskId: id } })
    }
    return { before: t, after: updated! }
  })

  const services = useServices()
  await getQueue(services.redis, QUEUE.followup).remove(followupJobId(result.before)).catch(() => {})
  if (result.after.status === 'scheduled' && result.after.kind === 'auto') await enqueueFollowups(services, user.workspaceId, [result.after])
  await publish(services.redis, { type: 'followup.updated', workspaceId: user.workspaceId })
  return result.after
})
