import { and, desc, eq, gte } from 'drizzle-orm'

// The requester's own exports from the last day (files are never listed for others).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'data:export')
  return withWorkspace(user.workspaceId, tx => tx.select({
    id: schema.dataExports.id, kind: schema.dataExports.kind, format: schema.dataExports.format, status: schema.dataExports.status,
    rowCount: schema.dataExports.rowCount, expiresAt: schema.dataExports.expiresAt, downloadedAt: schema.dataExports.downloadedAt,
    filters: schema.dataExports.filters, createdAt: schema.dataExports.createdAt
  }).from(schema.dataExports)
    .where(and(eq(schema.dataExports.requestedBy, user.id), gte(schema.dataExports.createdAt, new Date(Date.now() - 86_400_000))))
    .orderBy(desc(schema.dataExports.createdAt)).limit(20))
})
