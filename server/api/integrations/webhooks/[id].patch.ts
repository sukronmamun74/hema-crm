import { eq } from 'drizzle-orm'
import { webhookUpdateSchema } from '#shared/schemas/webhooks'

// Change events / pause / resume; a new URL needs step-up (SEC-OWH-1).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'webhooks:manage')
  const body = await readValidatedBody(event, webhookUpdateSchema.parse)
  const url = body.url !== undefined ? assertWebhookUrl(body.url) : undefined
  if (url !== undefined) await requireStepUp(event, user, body.code!)
  const row = await withWorkspace(user.workspaceId, async (tx) => {
    const ep = await loadEndpoint(tx, user.workspaceId, getRouterParam(event, 'id'))
    const [u] = await tx.update(schema.webhookEndpoints).set({
      ...(url !== undefined ? { url } : {}),
      ...(body.events ? { events: [...new Set(body.events)] } : {}),
      // Resuming clears the failure counter and the automatic-disable reason.
      ...(body.active !== undefined ? { active: body.active, disabledReason: body.active ? null : 'paused', ...(body.active ? { consecutiveFailures: 0 } : {}) } : {}),
      updatedAt: new Date()
    }).where(eq(schema.webhookEndpoints.id, ep.id)).returning()
    return u!
  })
  await audit(event, {
    action: 'webhook.updated', targetType: 'webhook_endpoint', targetId: row.id,
    meta: { fields: Object.keys(body).filter(k => k !== 'code'), ...(url ? { host: new URL(url).hostname } : {}) }
  })
  return endpointView(row)
})
