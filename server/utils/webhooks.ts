import { and, eq } from 'drizzle-orm'
import { URL_REJECTION_LABEL, validateWebhookUrl } from '../services/webhooks'

/** The app's own hosts, never a valid target (SEC-OWH-2). */
export function appHosts() {
  const site = useRuntimeConfig().siteUrl as string
  try {
    return site ? [new URL(site).hostname] : []
  } catch {
    return []
  }
}

export function assertWebhookUrl(raw: string) {
  const v = validateWebhookUrl(raw, appHosts())
  if (!v.ok) throw createError({ statusCode: 422, statusMessage: URL_REJECTION_LABEL[v.reason] })
  return v.url
}

export async function loadEndpoint(tx: Tx, workspaceId: string, id: string | undefined) {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'Webhook tidak ditemukan' })
  const [row] = await tx.select().from(schema.webhookEndpoints)
    .where(and(eq(schema.webhookEndpoints.id, id), eq(schema.webhookEndpoints.workspaceId, workspaceId))).limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Webhook tidak ditemukan' })
  return row
}

/** Public view of an endpoint: no secret, ever. */
export function endpointView(e: typeof schema.webhookEndpoints.$inferSelect) {
  return {
    id: e.id, url: e.url, events: e.events, active: e.active, disabledReason: e.disabledReason,
    consecutiveFailures: e.consecutiveFailures, lastStatus: e.lastStatus, lastAttemptAt: e.lastAttemptAt, createdAt: e.createdAt
  }
}
