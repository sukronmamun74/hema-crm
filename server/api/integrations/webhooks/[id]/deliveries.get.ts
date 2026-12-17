import { and, desc, eq } from 'drizzle-orm'
import { DELIVERY_ERROR_LABEL } from '../../../../services/webhooks'

// Last 50 deliveries: event, status and error category only (SEC-OWH-4/9).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'webhooks:manage')
  return withWorkspace(user.workspaceId, async (tx) => {
    const ep = await loadEndpoint(tx, user.workspaceId, getRouterParam(event, 'id'))
    const rows = await tx.select({
      id: schema.webhookDeliveries.id, event: schema.webhookDeliveries.event, eventId: schema.webhookDeliveries.eventId,
      status: schema.webhookDeliveries.status, attempts: schema.webhookDeliveries.attempts, responseStatus: schema.webhookDeliveries.responseStatus,
      lastError: schema.webhookDeliveries.lastError, createdAt: schema.webhookDeliveries.createdAt, sentAt: schema.webhookDeliveries.sentAt
    }).from(schema.webhookDeliveries)
      .where(and(eq(schema.webhookDeliveries.workspaceId, user.workspaceId), eq(schema.webhookDeliveries.endpointId, ep.id)))
      .orderBy(desc(schema.webhookDeliveries.createdAt)).limit(50)
    return rows.map(r => ({ ...r, errorLabel: r.lastError ? DELIVERY_ERROR_LABEL[r.lastError] ?? 'Gagal' : null }))
  })
})
