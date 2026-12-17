import { eq } from 'drizzle-orm'
import { webhookCodeSchema } from '#shared/schemas/webhooks'

// New signing secret, shown once (SEC-OWH-1/6). The old one stops working immediately.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'webhooks:manage')
  const { code } = await readValidatedBody(event, webhookCodeSchema.parse)
  await requireStepUp(event, user, code)
  const secret = randomToken(32)
  const id = await withWorkspace(user.workspaceId, async (tx) => {
    const ep = await loadEndpoint(tx, user.workspaceId, getRouterParam(event, 'id'))
    await tx.update(schema.webhookEndpoints).set({ secretEnc: encryptSecret(secret), updatedAt: new Date() }).where(eq(schema.webhookEndpoints.id, ep.id))
    return ep.id
  })
  await audit(event, { action: 'webhook.secret_rotated', targetType: 'webhook_endpoint', targetId: id })
  return { secret }
})
