// Booking from chat (Fase 5, FR-AI-04). Under RLS (migration 0018).
import { sql } from 'drizzle-orm'
import { index, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, updatedAt } from './_shared'
import { users, workspaces } from './tenancy'
import { contacts, conversations, leads } from './crm'
import { aiRuns } from './ai'

export const bookingStatusEnum = pgEnum('booking_status', ['pending', 'confirmed', 'cancelled', 'done', 'no_show'])
export const bookingSourceEnum = pgEnum('booking_source', ['ai', 'manual'])

export const bookings = pgTable('bookings', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  conversationId: uuid('conversation_id').references(() => conversations.id),
  leadId: uuid('lead_id').references(() => leads.id),
  /** Stored in UTC; shown and chosen in the workspace timezone (SEC-BKG-7). */
  slotStart: timestamp('slot_start', { withTimezone: true }).notNull(),
  slotEnd: timestamp('slot_end', { withTimezone: true }).notNull(),
  status: bookingStatusEnum('status').notNull().default('pending'),
  source: bookingSourceEnum('source').notNull(),
  /** Untrusted text (from the customer via AI, or from CS); shown as plain text only (SEC-BKG-8). */
  note: text('note'),
  createdBy: uuid('created_by').references(() => users.id),
  aiRunId: uuid('ai_run_id').references(() => aiRuns.id),
  /** AI: "<conversation>:<tool_use_id>"; manual: client UUID. Retries return the same booking (SEC-BKG-4). */
  idempotencyKey: text('idempotency_key').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [
  uniqueIndex('bookings_idem_uq').on(t.workspaceId, t.idempotencyKey),
  index('bookings_ws_slot_idx').on(t.workspaceId, t.slotStart),
  index('bookings_contact_idx').on(t.contactId),
  // One contact cannot hold the same slot twice (SEC-BKG-3).
  uniqueIndex('bookings_contact_slot_active_uq').on(t.workspaceId, t.contactId, t.slotStart).where(sql`status in ('pending', 'confirmed')`)
])
