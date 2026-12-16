// CRM core tables. Created in Fase 1 so later phases build on a stable schema;
// they are filled by the inbox/lead features in Fase 2. All carry workspace_id and are
// protected by PostgreSQL Row Level Security (see migration 0001_rls.sql). SEC-AZ-3
import { sql } from 'drizzle-orm'
import { bigint, boolean, index, integer, jsonb, pgEnum, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, deletedAt, id, updatedAt } from './_shared'
import { users, workspaces } from './tenancy'

export const channelTypeEnum = pgEnum('channel_type', ['whatsapp', 'instagram', 'messenger', 'lead_ads', 'webform', 'webchat', 'manual'])
export const conversationModeEnum = pgEnum('conversation_mode', ['ai', 'assist', 'human'])
export const conversationStatusEnum = pgEnum('conversation_status', ['open', 'closed'])
export const messageDirectionEnum = pgEnum('message_direction', ['in', 'out'])
export const senderTypeEnum = pgEnum('sender_type', ['contact', 'user', 'ai', 'system'])
export const messageStatusEnum = pgEnum('message_status', ['queued', 'sent', 'delivered', 'read', 'failed', 'received'])
export const stageKindEnum = pgEnum('stage_kind', ['open', 'won', 'lost'])
export const leadStatusEnum = pgEnum('lead_status', ['open', 'won', 'lost'])

const ws = () => uuid('workspace_id').notNull().references(() => workspaces.id)

export const contacts = pgTable('contacts', {
  id: id(),
  workspaceId: ws(),
  name: text('name'),
  phoneE164: text('phone_e164'),
  email: text('email'),
  igId: text('ig_id'),
  psid: text('psid'),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  notes: text('notes'),
  optInAt: timestamp('opt_in_at', { withTimezone: true }),
  optOutAt: timestamp('opt_out_at', { withTimezone: true }),
  anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt()
}, t => [
  uniqueIndex('contacts_ws_phone_uq').on(t.workspaceId, t.phoneE164),
  index('contacts_ws_email_idx').on(t.workspaceId, t.email)
])

export const conversations = pgTable('conversations', {
  id: id(),
  workspaceId: ws(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  channel: channelTypeEnum('channel').notNull(),
  assigneeId: uuid('assignee_id').references(() => users.id),
  mode: conversationModeEnum('mode').notNull().default('assist'),
  status: conversationStatusEnum('status').notNull().default('open'),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  lastInboundAt: timestamp('last_inbound_at', { withTimezone: true }),
  unreadCount: integer('unread_count').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [
  index('conversations_ws_last_idx').on(t.workspaceId, t.lastMessageAt),
  index('conversations_ws_assignee_idx').on(t.workspaceId, t.assigneeId)
])

export const messages = pgTable('messages', {
  id: id(),
  workspaceId: ws(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id),
  direction: messageDirectionEnum('direction').notNull(),
  senderType: senderTypeEnum('sender_type').notNull(),
  senderUserId: uuid('sender_user_id').references(() => users.id),
  isInternalNote: boolean('is_internal_note').notNull().default(false),
  body: text('body'),
  mediaKey: text('media_key'),
  mediaMime: text('media_mime'),
  providerMessageId: text('provider_message_id'),
  status: messageStatusEnum('status').notNull(),
  statusAt: jsonb('status_at').notNull().default(sql`'{}'::jsonb`),
  createdAt: createdAt()
}, t => [
  index('messages_conv_created_idx').on(t.conversationId, t.createdAt),
  uniqueIndex('messages_provider_uq').on(t.workspaceId, t.providerMessageId)
])

export const pipelines = pgTable('pipelines', {
  id: id(),
  workspaceId: ws(),
  name: text('name').notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt()
})

export const stages = pgTable('stages', {
  id: id(),
  workspaceId: ws(),
  pipelineId: uuid('pipeline_id').notNull().references(() => pipelines.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  position: smallint('position').notNull(),
  kind: stageKindEnum('kind').notNull().default('open'),
  color: text('color').notNull().default('neutral'),
  createdAt: createdAt()
}, t => [
  index('stages_pipeline_idx').on(t.pipelineId, t.position)
])

export const leads = pgTable('leads', {
  id: id(),
  workspaceId: ws(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  pipelineId: uuid('pipeline_id').notNull().references(() => pipelines.id),
  stageId: uuid('stage_id').notNull().references(() => stages.id),
  ownerId: uuid('owner_id').references(() => users.id),
  title: text('title'),
  valueIdr: bigint('value_idr', { mode: 'number' }),
  score: smallint('score'),
  scoreReasons: jsonb('score_reasons'),
  status: leadStatusEnum('status').notNull().default('open'),
  lostReason: text('lost_reason'),
  source: jsonb('source').notNull().default(sql`'{}'::jsonb`),
  expectedCloseAt: timestamp('expected_close_at', { withTimezone: true }),
  stageEnteredAt: timestamp('stage_entered_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt()
}, t => [
  index('leads_ws_stage_idx').on(t.workspaceId, t.stageId),
  index('leads_ws_created_idx').on(t.workspaceId, t.createdAt)
])

/** Domain event log — the source for reports (frd.md §11). */
export const activities = pgTable('activities', {
  id: id(),
  workspaceId: ws(),
  actorType: senderTypeEnum('actor_type').notNull(),
  actorId: uuid('actor_id'),
  verb: text('verb').notNull(),
  objectType: text('object_type').notNull(),
  objectId: uuid('object_id').notNull(),
  meta: jsonb('meta').notNull().default(sql`'{}'::jsonb`),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow()
}, t => [
  index('activities_ws_at_idx').on(t.workspaceId, t.at),
  index('activities_object_idx').on(t.objectType, t.objectId)
])

/** Raw inbound webhook events for idempotency and replay (FR-CHAN-03/04). */
export const webhookEvents = pgTable('webhook_events', {
  id: id(),
  provider: text('provider').notNull(),
  externalId: text('external_id').notNull(),
  payload: jsonb('payload').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
  error: text('error')
}, t => [
  uniqueIndex('webhook_events_provider_ext_uq').on(t.provider, t.externalId)
])
