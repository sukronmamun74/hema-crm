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
export const channelStatusEnum = pgEnum('channel_status', ['active', 'disabled', 'error'])
export const followupStatusEnum = pgEnum('followup_status', ['scheduled', 'sent', 'replied', 'cancelled', 'failed', 'done'])
export const followupKindEnum = pgEnum('followup_kind', ['auto', 'reminder'])

const ws = () => uuid('workspace_id').notNull().references(() => workspaces.id)

export const contacts = pgTable('contacts', {
  id: id(),
  workspaceId: ws(),
  name: text('name'),
  phoneE164: text('phone_e164'),
  email: text('email'),
  igId: text('ig_id'),
  psid: text('psid'),
  /** Anonymous website chat visitor (FR-CHAN-08); random, issued by the widget session. */
  visitorId: text('visitor_id'),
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
  uniqueIndex('contacts_ws_ig_uq').on(t.workspaceId, t.igId),
  uniqueIndex('contacts_ws_psid_uq').on(t.workspaceId, t.psid),
  uniqueIndex('contacts_ws_visitor_uq').on(t.workspaceId, t.visitorId),
  index('contacts_ws_email_idx').on(t.workspaceId, t.email)
])

export interface ChannelConfig {
  // WhatsApp
  wabaId?: string
  displayPhone?: string
  simulated?: boolean
  // Messenger / Instagram / Lead Ads: the Facebook Page that owns the token
  pageId?: string
  pageName?: string
  // Website chat widget (FR-CHAN-08)
  allowedOrigins?: string[]
  title?: string
  greeting?: string
}

/**
 * A connected messaging account (FR-CHAN-01). Secrets live only in `accessTokenEnc`
 * (AES-256-GCM, NUXT_ENCRYPTION_KEY) and never leave the server.
 */
export const channels = pgTable('channels', {
  id: id(),
  workspaceId: ws(),
  type: channelTypeEnum('type').notNull(),
  name: text('name').notNull(),
  /**
   * Routing key for inbound webhooks, unique per type: WhatsApp phone_number_id, Messenger/Lead Ads
   * page id, Instagram account id, or the public widget key for webchat.
   */
  externalId: text('external_id').notNull(),
  config: jsonb('config').$type<ChannelConfig>().notNull().default(sql`'{}'::jsonb`),
  accessTokenEnc: text('access_token_enc'),
  status: channelStatusEnum('status').notNull().default('active'),
  defaultMode: conversationModeEnum('default_mode').notNull().default('assist'),
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [
  uniqueIndex('channels_type_external_uq').on(t.type, t.externalId)
])

export const conversations = pgTable('conversations', {
  id: id(),
  workspaceId: ws(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  channel: channelTypeEnum('channel').notNull(),
  channelId: uuid('channel_id').references(() => channels.id),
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
  index('conversations_ws_assignee_idx').on(t.workspaceId, t.assigneeId),
  index('conversations_contact_idx').on(t.contactId)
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
  mediaName: text('media_name'),
  mediaSize: integer('media_size'),
  templateName: text('template_name'),
  templateParams: jsonb('template_params').$type<string[]>(),
  error: text('error'),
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
  product: text('product'),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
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
  index('leads_ws_created_idx').on(t.workspaceId, t.createdAt),
  index('leads_contact_idx').on(t.contactId),
  index('leads_ws_owner_idx').on(t.workspaceId, t.ownerId)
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
  /** Resolved from the registered channel at receive time; never taken from the payload. */
  workspaceId: uuid('workspace_id').references(() => workspaces.id),
  channelId: uuid('channel_id').references(() => channels.id),
  provider: text('provider').notNull(),
  externalId: text('external_id').notNull(),
  payload: jsonb('payload').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
  error: text('error')
}, t => [
  uniqueIndex('webhook_events_provider_ext_uq').on(t.provider, t.externalId)
])

/** Saved replies opened with "/" in the composer (FR-INBOX-06). */
export const quickReplies = pgTable('quick_replies', {
  id: id(),
  workspaceId: ws(),
  shortcut: text('shortcut').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [
  uniqueIndex('quick_replies_ws_shortcut_uq').on(t.workspaceId, t.shortcut)
])

/** Approved WhatsApp message templates, needed outside the 24-hour window (FR-INBOX-05). */
export const messageTemplates = pgTable('message_templates', {
  id: id(),
  workspaceId: ws(),
  name: text('name').notNull(),
  language: text('language').notNull().default('id'),
  category: text('category').notNull().default('UTILITY'),
  /** Body with {{1}}, {{2}} placeholders, as approved by Meta. */
  body: text('body').notNull(),
  variableCount: smallint('variable_count').notNull().default(0),
  approved: boolean('approved').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [
  uniqueIndex('message_templates_ws_name_lang_uq').on(t.workspaceId, t.name, t.language)
])

/** A later step of a follow-up sequence (FR-FUP-04): runs `delayMinutes` after the previous step was sent. */
export interface FollowupStep {
  delayMinutes: number
  message: string
  templateId?: string | null
  /** Let the Follow-up Agent rewrite the message for this lead (FR-AI-08); the message is the fallback. */
  aiPersonal?: boolean
}

/** Follow-up rule: step 1 in the columns below, up to 4 more in extra_steps. FR-FUP-01/04 */
export const followupRules = pgTable('followup_rules', {
  id: id(),
  workspaceId: ws(),
  name: text('name').notNull(),
  triggerStageId: uuid('trigger_stage_id').notNull().references(() => stages.id, { onDelete: 'cascade' }),
  delayMinutes: integer('delay_minutes').notNull(),
  /** Text sent when the 24-hour window is open. */
  message: text('message').notNull(),
  /** Template used when the window is closed; without it the task becomes a reminder. */
  templateId: uuid('template_id').references(() => messageTemplates.id, { onDelete: 'set null' }),
  aiPersonal: boolean('ai_personal').notNull().default(false),
  extraSteps: jsonb('extra_steps').$type<FollowupStep[]>().notNull().default([]),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
})

export const followupTasks = pgTable('followup_tasks', {
  id: id(),
  workspaceId: ws(),
  leadId: uuid('lead_id').references(() => leads.id),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  ruleId: uuid('rule_id').references(() => followupRules.id, { onDelete: 'set null' }),
  kind: followupKindEnum('kind').notNull().default('auto'),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
  status: followupStatusEnum('status').notNull().default('scheduled'),
  message: text('message'),
  note: text('note'),
  attempt: smallint('attempt').notNull().default(0),
  /** 0 = the rule's first step, n = extra_steps[n-1]. */
  step: smallint('step').notNull().default(0),
  cancelReason: text('cancel_reason'),
  messageId: uuid('message_id').references(() => messages.id),
  createdBy: uuid('created_by').references(() => users.id),
  assigneeId: uuid('assignee_id').references(() => users.id),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, t => [
  index('followup_tasks_ws_due_idx').on(t.workspaceId, t.status, t.dueAt),
  index('followup_tasks_contact_idx').on(t.contactId)
])

export const exportStatusEnum = pgEnum('export_status', ['queued', 'running', 'ready', 'failed', 'expired'])
export const EXPORT_KINDS = ['leads', 'contacts', 'conversations', 'followups', 'ai_runs'] as const
export const exportKindEnum = pgEnum('export_kind', EXPORT_KINDS)

/** FR-RPT-13: queued CSV/XLSX export; the file is downloadable once, within 1 hour. */
export const dataExports = pgTable('data_exports', {
  id: id(),
  workspaceId: ws(),
  requestedBy: uuid('requested_by').notNull().references(() => users.id),
  kind: exportKindEnum('kind').notNull(),
  format: text('format').$type<'csv' | 'xlsx'>().notNull(),
  filters: jsonb('filters').$type<{ from?: string, to?: string }>().notNull().default({}),
  status: exportStatusEnum('status').notNull().default('queued'),
  fileKey: text('file_key'),
  rowCount: integer('row_count'),
  error: text('error'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  downloadedAt: timestamp('downloaded_at', { withTimezone: true }),
  createdAt: createdAt()
}, t => [
  index('data_exports_ws_created_idx').on(t.workspaceId, t.createdAt)
])
