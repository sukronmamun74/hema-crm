import { desc, eq } from 'drizzle-orm'

// Recent imports (counts only).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'contacts:import')
  const rows = await withWorkspace(user.workspaceId, tx => tx.select({
    id: schema.contactImports.id, status: schema.contactImports.status, rowCount: schema.contactImports.rowCount,
    created: schema.contactImports.created, skipped: schema.contactImports.skipped, failed: schema.contactImports.failed,
    hasReport: schema.contactImports.reportKey, error: schema.contactImports.error, createdAt: schema.contactImports.createdAt,
    finishedAt: schema.contactImports.finishedAt, expiresAt: schema.contactImports.expiresAt, by: schema.users.name
  }).from(schema.contactImports)
    .leftJoin(schema.users, eq(schema.users.id, schema.contactImports.createdBy))
    .where(eq(schema.contactImports.workspaceId, user.workspaceId))
    .orderBy(desc(schema.contactImports.createdAt)).limit(10))
  return rows.map(r => ({ ...r, hasReport: !!r.hasReport }))
})
