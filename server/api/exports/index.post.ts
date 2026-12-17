import { exportCreateSchema } from '#shared/schemas/export'
import { QUEUE, getQueue } from '../../services/queues'
import type { ExportJob } from '../../services/queues'

// FR-RPT-13: exports run in the queue; the result is a one-time download valid for 1 hour.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'data:export')
  await enforceRateLimit(event, `export:${user.id}`, 10, 3600)
  const body = await readValidatedBody(event, exportCreateSchema.parse)
  await requireStepUp(event, user, body.totpCode)
  const [row] = await withWorkspace(user.workspaceId, tx => tx.insert(schema.dataExports).values({
    workspaceId: user.workspaceId, requestedBy: user.id, kind: body.kind, format: body.format,
    filters: { ...(body.from ? { from: body.from } : {}), ...(body.to ? { to: body.to } : {}) }
  }).returning())
  await getQueue(useServices().redis, QUEUE.export).add('build', { exportId: row!.id, workspaceId: user.workspaceId } satisfies ExportJob, { jobId: row!.id, attempts: 1 })
  await audit(event, { action: 'export.requested', targetType: 'export', targetId: row!.id, meta: { kind: body.kind, format: body.format, from: body.from, to: body.to } })
  setResponseStatus(event, 202)
  return { id: row!.id, status: row!.status }
})
