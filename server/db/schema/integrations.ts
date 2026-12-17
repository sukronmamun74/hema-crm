// Outbound webhooks (Fase 5, security.md §17 SEC-OWH-*). Under RLS (migration 0019).
import { sql } from 'drizzle-orm'
import { boolean, index, integer, jsonb, pgEnum, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, updatedAt } from './_shared'
import { users, workspaces } from './tenancy'

export const WEBHOOK_EVENTS = ['lead.created', 'lead.stage_changed', 'booking.created', 'booking.updated'] as const
export type WebhookEvent = typeof WEBHOOK_EVENTS[number] | 'ping'

export const webhookEndpoints = pgTable('webhook_endpoints', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  /** Validated on save and again at send time (SEC-OWH-2/3). */
  url: text('url').notNull(),
  events: text('events').array().notNull(),
  /** 32-byte signing secret, AES-GCM encrypted; shown once (SEC-OWH-6). */
  secretEnc: text('secret_enc').notNull(),
  active: boolean('active').notNull().default(true),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  disabledReason: text('disabled_reason'),
  lastStatus: text('last_status'),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [index('webhook_endpoints_ws_idx').on(t.workspaceId)])

export const webhookDeliveryStatusEnum = pgEnum('webhook_delivery_status', ['pending', 'sent', 'failed', 'dead'])

/** Outbox: written in the same transaction as the change, sent by the worker (SEC-OWH-8). */
export const webhookDeliveries = pgTable('webhook_deliveries', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  endpointId: uuid('endpoint_id').notNull().references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
  event: text('event').notNull(),
  /** Stable per event and endpoint; receivers dedupe on X-Hema-Event-Id. */
  eventId: uuid('event_id').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  status: webhookDeliveryStatusEnum('status').notNull().default('pending'),
  attempts: smallint('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  /** Error category only (SEC-OWH-4/9), never a response body or the URL. */
  lastError: text('last_error'),
  responseStatus: smallint('response_status'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: createdAt()
}, t => [
  index('webhook_deliveries_due_idx').on(t.nextAttemptAt).where(sql`status in ('pending', 'failed')`),
  index('webhook_deliveries_endpoint_idx').on(t.endpointId, t.createdAt),
  uniqueIndex('webhook_deliveries_event_uq').on(t.endpointId, t.eventId)
])
