import { sql } from 'drizzle-orm'
import { boolean, index, inet, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, deletedAt, id, ROLES, updatedAt } from './_shared'

export const roleEnum = pgEnum('role', ROLES)

/** FR-SET-01..03, 06: business settings kept with the workspace. */
export interface DayHours { open: string, close: string }
export interface WorkspaceSettings {
  /** 0 = Sunday … 6 = Saturday; null = closed that day. Missing = always open. */
  businessHours?: (DayHours | null)[]
  /** YYYY-MM-DD in the workspace timezone. */
  holidays?: string[]
  outOfHoursReply?: { enabled: boolean, text: string }
  /** First-response SLA per channel, in minutes. */
  slaMinutes?: Record<string, number>
  tags?: string[]
  lostReasons?: string[]
  /** Fase 5 booking from chat (FR-AI-04). Missing = booking off. */
  booking?: BookingSettings
}

export interface BookingSettings {
  enabled: boolean
  /** Length of one appointment and the grid start times sit on. */
  slotMinutes: number
  /** Appointments that may share one start time (e.g. number of therapists). */
  capacity: number
  /** How far ahead customers may book, in days. */
  horizonDays: number
  /** Minimum notice before a slot, in hours. */
  leadTimeHours: number
  /** Let the AI (AI mode) check and book slots in chat. */
  aiEnabled: boolean
  /** AI bookings start as pending until a CS confirms, or confirmed straight away. */
  aiStatus: 'pending' | 'confirmed'
  /** AI bookings per workspace per day before the AI hands off instead. */
  aiDailyCap: number
}

export const workspaces = pgTable('workspaces', {
  id: id(),
  name: text('name').notNull(),
  timezone: text('timezone').notNull().default('Asia/Jakarta'),
  currency: text('currency').notNull().default('IDR'),
  settings: jsonb('settings').$type<WorkspaceSettings>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt()
})

export const users = pgTable('users', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  email: text('email').notNull(),
  name: text('name').notNull(),
  role: roleEnum('role').notNull().default('agent'),
  passwordHash: text('password_hash').notNull(),
  active: boolean('active').notNull().default(true),
  // TOTP secrets are encrypted at rest with NUXT_ENCRYPTION_KEY (AES-256-GCM). SEC-AUTH-4
  totpSecretEnc: text('totp_secret_enc'),
  totpPendingEnc: text('totp_pending_enc'),
  totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
  totpLastTimeStep: integer('totp_last_time_step'),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt()
}, t => [
  // Emails are stored lower-cased; unique across the installation (one login per email).
  uniqueIndex('users_email_uq').on(t.email),
  index('users_workspace_idx').on(t.workspaceId)
])

/** Server-side session registry: the sealed cookie only carries the session id. FR-AUTH-03 */
export const sessions = pgTable('sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  ip: inet('ip'),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true })
}, t => [
  index('sessions_user_idx').on(t.userId)
])

/** One-time 2FA backup codes, stored as SHA-256 hashes. */
export const backupCodes = pgTable('backup_codes', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt()
}, t => [
  index('backup_codes_user_idx').on(t.userId)
])

export const invites = pgTable('invites', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  email: text('email').notNull(),
  role: roleEnum('role').notNull(),
  tokenHash: text('token_hash').notNull(),
  invitedBy: uuid('invited_by').notNull().references(() => users.id),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt()
}, t => [
  uniqueIndex('invites_token_uq').on(t.tokenHash),
  index('invites_workspace_idx').on(t.workspaceId)
])

export const passwordResets = pgTable('password_resets', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt()
}, t => [
  uniqueIndex('password_resets_token_uq').on(t.tokenHash)
])

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  workspaceId: uuid('workspace_id').references(() => workspaces.id),
  userId: uuid('user_id').references(() => users.id),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  ip: inet('ip'),
  userAgent: text('user_agent'),
  meta: jsonb('meta').notNull().default(sql`'{}'::jsonb`),
  createdAt: createdAt()
}, t => [
  index('audit_logs_ws_created_idx').on(t.workspaceId, t.createdAt)
])
