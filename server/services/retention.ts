import { and, isNotNull, isNull, lt, or } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { ServiceCtx } from './context'

// security.md (UU PDP, minimisation): raw provider payloads are only needed for idempotency and
// short-term replay. Processed events older than this are deleted (`purge-retention`).
export const WEBHOOK_RETENTION_DAYS = 30
// Events that never processed are kept longer for investigation, then go too (litar L-6).
export const WEBHOOK_FAILED_RETENTION_DAYS = 90

export async function purgeRetention(ctx: Pick<ServiceCtx, 'db' | 'log'>, now = new Date()) {
  const cutoff = new Date(now.getTime() - WEBHOOK_RETENTION_DAYS * 86_400_000)
  const failedCutoff = new Date(now.getTime() - WEBHOOK_FAILED_RETENTION_DAYS * 86_400_000)
  const gone = await ctx.db.delete(schema.webhookEvents)
    .where(or(
      and(isNotNull(schema.webhookEvents.processedAt), lt(schema.webhookEvents.receivedAt, cutoff)),
      and(isNull(schema.webhookEvents.processedAt), lt(schema.webhookEvents.receivedAt, failedCutoff))
    ))
    .returning({ id: schema.webhookEvents.id })
  if (gone.length) ctx.log.info({ count: gone.length }, 'purged old webhook events')
  return gone.length
}
