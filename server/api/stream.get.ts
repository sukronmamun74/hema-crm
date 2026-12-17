import { and, eq } from 'drizzle-orm'
import type { DomainEvent } from '../services/events'

const RECHECK_MS = 30_000
const HEARTBEAT_MS = 25_000

// FR-INBOX-02 / SEC-SSE-1: per-user event stream; IDs only, visibility re-checked per event.
export default defineEventHandler(async (event) => {
  const { user, sid } = requirePermission(event, 'inbox:view')
  if (!acquireStream(user.id)) throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak tab terbuka' })

  const stream = createEventStream(event)
  let current = user
  let closed = false

  const visible = async (e: DomainEvent) => {
    if (e.workspaceId !== current.workspaceId) return false
    if (e.type === 'ai.budget') return can(current.role, 'ai:manage')
    // Bookings: a bare 'something changed' ping; the list API applies the agent scope.
    if (e.type === 'booking.updated') return can(current.role, 'bookings:view')
    // Lead/follow-up events: only for leads this user may see (no IDs of others' leads).
    if (!e.conversationId) {
      if (!e.leadId || can(current.role, 'leads:view_all')) return true
      const [lead] = await withWorkspace(current.workspaceId, tx => tx.select({ id: schema.leads.id }).from(schema.leads)
        .where(and(eq(schema.leads.id, e.leadId!), leadScope(current))).limit(1))
      return !!lead
    }
    if (can(current.role, 'inbox:view_all')) return true
    const [conv] = await withWorkspace(current.workspaceId, tx => tx.select({ assigneeId: schema.conversations.assigneeId })
      .from(schema.conversations).where(eq(schema.conversations.id, e.conversationId!)).limit(1))
    // A conversation that was just moved away from this user still gets one update so the UI can drop it.
    return !!conv && (canSeeConversation(current, conv.assigneeId) || e.assigneeId === current.id)
  }

  const off = onDomainEvent((e) => {
    void visible(e).then(async (ok) => {
      if (!ok || closed) return
      await stream.push({ event: e.type, data: JSON.stringify({ type: e.type, conversationId: e.conversationId, messageId: e.messageId, leadId: e.leadId }) })
    }).catch(() => {})
  })

  const heartbeat = setInterval(() => void stream.push({ event: 'ping', data: '{}' }).catch(() => {}), HEARTBEAT_MS)
  // Re-validate the session: revoked, expired, deactivated or role changed → close (SEC-SSE-1).
  const recheck = setInterval(async () => {
    const ctx = await resolveSession(event).catch(() => null)
    if (!ctx || ctx.sid !== sid || !can(ctx.user.role, 'inbox:view') || ctx.user.role !== current.role) {
      await stream.close()
      return
    }
    current = ctx.user
  }, RECHECK_MS)

  stream.onClosed(() => {
    closed = true
    off()
    clearInterval(heartbeat)
    clearInterval(recheck)
    releaseStream(user.id)
  })
  // Flush headers right away so proxies/dev servers don't hold the response until the first event.
  void stream.push({ event: 'ready', data: '{}' }).catch(() => {})
  return stream.send()
})
