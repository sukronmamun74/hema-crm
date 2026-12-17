import { asc, eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'webhooks:manage')
  const rows = await withWorkspace(user.workspaceId, tx => tx.select().from(schema.webhookEndpoints)
    .where(eq(schema.webhookEndpoints.workspaceId, user.workspaceId)).orderBy(asc(schema.webhookEndpoints.createdAt)))
  return rows.map(endpointView)
})
