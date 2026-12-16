import type { H3Event } from 'h3'

interface AuditEntry {
  action: string
  workspaceId?: string | null
  userId?: string | null
  targetType?: string
  targetId?: string
  meta?: Record<string, unknown>
}

/** Append-only audit trail (SEC-AZ-5). Never put secrets or message content in meta. */
export async function audit(event: H3Event | null, entry: AuditEntry) {
  const ctx = event?.context.auth
  try {
    await useDb().insert(schema.auditLogs).values({
      action: entry.action,
      workspaceId: entry.workspaceId ?? ctx?.user.workspaceId ?? null,
      userId: entry.userId ?? ctx?.user.id ?? null,
      targetType: entry.targetType,
      targetId: entry.targetId,
      meta: entry.meta ?? {},
      ip: event ? clientIp(event) : null,
      userAgent: event ? userAgent(event) : null
    })
  } catch (err) {
    // Auditing must not break the request, but a failure has to be visible.
    useLogger().error({ err, action: entry.action }, 'audit write failed')
  }
}
