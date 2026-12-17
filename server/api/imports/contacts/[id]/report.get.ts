import { and, eq, gt } from 'drizzle-orm'
import { getObject } from '../../../../services/storage'

// Failed-row report (CSV, formula-safe), only for contacts:import holders, until it expires (SEC-IMP-7/8).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'contacts:import')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const [imp] = await withWorkspace(user.workspaceId, tx => tx.select({ reportKey: schema.contactImports.reportKey, failed: schema.contactImports.failed })
    .from(schema.contactImports)
    .where(and(eq(schema.contactImports.id, id), eq(schema.contactImports.workspaceId, user.workspaceId), gt(schema.contactImports.expiresAt, new Date()))).limit(1))
  if (!imp?.reportKey) throw createError({ statusCode: 404, statusMessage: 'Laporan tidak tersedia' })
  const data = await getObject(useServices().config.storage, imp.reportKey)
  if (!data) throw createError({ statusCode: 410, statusMessage: 'Laporan sudah dihapus' })
  await audit(event, { action: 'contacts.import_report_downloaded', targetType: 'contact_import', targetId: id, meta: { rows: imp.failed } })
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="import-gagal.csv"',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  })
  return data
})
