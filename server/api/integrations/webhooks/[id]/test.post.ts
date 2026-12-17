import { emitWebhook } from '../../../../services/webhooks'

// Send a "ping" event to one endpoint (goes through the same outbox and checks).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'webhooks:manage')
  await enforceRateLimit(event, `webhook:test:${user.workspaceId}`, 10, 3600)
  await withWorkspace(user.workspaceId, async (tx) => {
    const ep = await loadEndpoint(tx, user.workspaceId, getRouterParam(event, 'id'))
    if (!ep.active) throw createError({ statusCode: 422, statusMessage: 'Aktifkan webhook dulu' })
    await emitWebhook(tx, user.workspaceId, 'ping', { message: 'Tes dari HEMA CRM' }, [ep.id])
  })
  return { ok: true }
})
