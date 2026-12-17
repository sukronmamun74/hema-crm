// Web push subscriptions (Fase 5, security.md §17 SEC-PUSH-*). Under RLS (migration 0021).
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id } from './_shared'
import { sessions, users, workspaces } from './tenancy'

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** The login session that subscribed; a revoked or expired session gets no pushes (SEC-PUSH-4). */
  sessionId: uuid('session_id').notNull().references(() => sessions.id, { onDelete: 'cascade' }),
  /** Push-service URL, host checked against an allowlist (SEC-PUSH-2). */
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true })
}, t => [
  uniqueIndex('push_subscriptions_ws_endpoint_uq').on(t.workspaceId, t.endpoint),
  index('push_subscriptions_user_idx').on(t.userId)
])
