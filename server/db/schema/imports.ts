// Contact import from CSV (Fase 5, security.md §17 SEC-IMP-*). Under RLS (migration 0020).
import { sql } from 'drizzle-orm'
import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id } from './_shared'
import { users, workspaces } from './tenancy'

export const IMPORT_FIELDS = ['name', 'phone', 'email', 'tags', 'notes'] as const
export type ImportField = typeof IMPORT_FIELDS[number]
export type ImportMapping = Partial<Record<ImportField, number>>

export const importStatusEnum = pgEnum('import_status', ['uploaded', 'processing', 'done', 'failed', 'expired'])

export const contactImports = pgTable('contact_imports', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  status: importStatusEnum('status').notNull().default('uploaded'),
  /** Storage key of the uploaded file; deleted once processed or expired. */
  fileKey: text('file_key'),
  headers: text('headers').array().notNull(),
  rowCount: integer('row_count').notNull(),
  mapping: jsonb('mapping').$type<ImportMapping>(),
  defaultTag: text('default_tag'),
  /** The uploader confirmed these people agreed to be contacted (SEC-IMP-6). */
  consentConfirmed: boolean('consent_confirmed').notNull().default(false),
  created: integer('created').notNull().default(0),
  skipped: integer('skipped').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  /** Failed-row report (CSV), kept 7 days, only for contacts:import holders (SEC-IMP-8). */
  reportKey: text('report_key'),
  error: text('error'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  createdAt: createdAt()
}, t => [
  index('contact_imports_ws_idx').on(t.workspaceId, t.createdAt),
  // One running import per workspace (SEC-IMP-9).
  uniqueIndex('contact_imports_one_active_uq').on(t.workspaceId).where(sql`status = 'processing'`)
])

/**
 * Keyed hashes (HMAC) of the phone/email of anonymised contacts, so a later import
 * cannot silently bring an erased person back (litar L-IMP-3, UU PDP). No plaintext.
 */
export const contactSuppressions = pgTable('contact_suppressions', {
  id: id(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id),
  hash: text('hash').notNull(),
  createdAt: createdAt()
}, t => [uniqueIndex('contact_suppressions_ws_hash_uq').on(t.workspaceId, t.hash)])
