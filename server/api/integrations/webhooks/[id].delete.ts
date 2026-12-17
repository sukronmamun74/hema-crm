import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'webhooks:manage')
  const id = await withWorkspace(user.workspaceId, async (tx) => {
    const ep = await loadEndpoint(tx, user.workspaceId, getRouterParam(event, 'id'))
    await tx.delete(schema.webhookEndpoints).where(eq(schema.webhookEndpoints.id, ep.id))
    return ep.id
  })
  await audit(event, { action: 'webhook.deleted', targetType: 'webhook_endpoint', targetId: id })
  return { ok: true }
})
