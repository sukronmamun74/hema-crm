import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { deleteObject, getObject } from '../../../services/storage'

// One-time download (FR-RPT-13): only the requester, only once, only within the hour. The
// row is claimed atomically, so two parallel requests cannot both get the file.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'data:export')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const [ex] = await withWorkspace(user.workspaceId, tx => tx.update(schema.dataExports)
    .set({ downloadedAt: sql`now()` })
    .where(and(
      eq(schema.dataExports.id, id), eq(schema.dataExports.requestedBy, user.id), eq(schema.dataExports.status, 'ready'),
      isNull(schema.dataExports.downloadedAt), gt(schema.dataExports.expiresAt, sql`now()`)
    )).returning())
  if (!ex?.fileKey) throw createError({ statusCode: 410, statusMessage: 'Link unduhan sudah dipakai atau kedaluwarsa' })
  const storage = useServices().config.storage
  const data = await getObject(storage, ex.fileKey)
  if (!data) throw createError({ statusCode: 410, statusMessage: 'File tidak ditemukan' })
  await deleteObject(storage, ex.fileKey).catch(() => {})
  await withWorkspace(user.workspaceId, tx => tx.update(schema.dataExports).set({ status: 'expired', fileKey: null }).where(eq(schema.dataExports.id, ex.id)))
  await audit(event, { action: 'export.downloaded', targetType: 'export', targetId: ex.id, meta: { kind: ex.kind, rows: ex.rowCount } })
  const stamp = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
  setResponseHeaders(event, {
    'content-type': ex.format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="hema-${ex.kind}-${stamp}.${ex.format}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  })
  return data
})
