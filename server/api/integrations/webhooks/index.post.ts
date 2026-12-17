import { count, eq } from 'drizzle-orm'
import { webhookCreateSchema } from '#shared/schemas/webhooks'
import { MAX_ENDPOINTS } from '../../../services/webhooks'

// SEC-OWH-1/2/6: step-up, URL checks, max 5 endpoints; the secret is returned once.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'webhooks:manage')
  const body = await readValidatedBody(event, webhookCreateSchema.parse)
  const url = assertWebhookUrl(body.url)
  await requireStepUp(event, user, body.code)
  const secret = randomToken(32)
  const created = await withWorkspace(user.workspaceId, async (tx) => {
    const [n] = await tx.select({ n: count() }).from(schema.webhookEndpoints).where(eq(schema.webhookEndpoints.workspaceId, user.workspaceId))
    if ((n?.n ?? 0) >= MAX_ENDPOINTS) throw createError({ statusCode: 422, statusMessage: `Maksimal ${MAX_ENDPOINTS} webhook` })
    const [row] = await tx.insert(schema.webhookEndpoints).values({
      workspaceId: user.workspaceId, url, events: [...new Set(body.events)], secretEnc: encryptSecret(secret), createdBy: user.id
    }).returning()
    return row!
  })
  // Audit without the URL path/query (SEC-OWH-9).
  await audit(event, { action: 'webhook.created', targetType: 'webhook_endpoint', targetId: created.id, meta: { host: new URL(url).hostname, events: created.events } })
  setResponseStatus(event, 201)
  return { ...endpointView(created), secret }
})
