import type { Redis } from 'ioredis'

/**
 * Realtime fan-out (FR-INBOX-02). Events carry IDs and minimal metadata only; clients fetch
 * content through authorized APIs (SEC-SSE-1).
 */
export interface DomainEvent {
  type: 'message.created' | 'message.status' | 'conversation.updated' | 'lead.updated' | 'followup.updated' | 'ai.draft' | 'ai.budget' | 'booking.updated'
  workspaceId: string
  conversationId?: string
  /** Assignee at publish time; the SSE handler re-checks visibility anyway. */
  assigneeId?: string | null
  messageId?: string
  leadId?: string
  /** Server-side only; never forwarded to clients (they refetch through /api/bookings). */
  bookingId?: string
}

export const EVENTS_CHANNEL = 'hema:events'

export async function publish(redis: Redis, event: DomainEvent) {
  await redis.publish(EVENTS_CHANNEL, JSON.stringify(event))
}
