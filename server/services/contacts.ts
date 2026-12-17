import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { suppressionHash } from './suppression'
import * as schema from '../db/schema'
import type { AppTx } from './context'

type Contact = typeof schema.contacts.$inferSelect

export class ContactOpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

const IDENTITY = ['phoneE164', 'email', 'igId', 'psid', 'visitorId'] as const

/** FR-CONT-03: likely duplicates of a contact (same phone tail, email or name). */
export async function findDuplicates(tx: AppTx, c: Contact, limit = 5) {
  const conds = []
  if (c.email) conds.push(eq(sql`lower(${schema.contacts.email})`, c.email.toLowerCase()))
  if (c.phoneE164) conds.push(eq(sql`right(${schema.contacts.phoneE164}, 9)`, c.phoneE164.slice(-9)))
  if (c.name && c.name.trim().length >= 3) conds.push(eq(sql`lower(trim(${schema.contacts.name}))`, c.name.trim().toLowerCase()))
  if (!conds.length) return []
  return tx.select({
    id: schema.contacts.id, name: schema.contacts.name, phoneE164: schema.contacts.phoneE164, email: schema.contacts.email,
    igId: schema.contacts.igId, psid: schema.contacts.psid, visitorId: schema.contacts.visitorId, createdAt: schema.contacts.createdAt
  }).from(schema.contacts)
    .where(and(ne(schema.contacts.id, c.id), isNull(schema.contacts.deletedAt), isNull(schema.contacts.anonymizedAt), or(...conds)))
    .limit(limit)
}

/**
 * Merge `sourceId` into `targetId` (FR-CONT-03). Every relation moves to the target; empty
 * fields on the target are filled from the source; the source is soft-deleted. Opt-out wins:
 * if either contact opted out, the merged contact stays opted out (SEC-CONT-5).
 */
export async function mergeContacts(tx: AppTx, workspaceId: string, targetId: string, sourceId: string, actorId: string) {
  if (targetId === sourceId) throw new ContactOpError(422, 'Pilih dua kontak yang berbeda')
  const rows = await tx.select().from(schema.contacts).where(inArray(schema.contacts.id, [targetId, sourceId])).for('update')
  const target = rows.find(r => r.id === targetId)
  const source = rows.find(r => r.id === sourceId)
  if (!target || !source || target.deletedAt || source.deletedAt) throw new ContactOpError(404, 'Kontak tidak ditemukan')
  if (target.anonymizedAt || source.anonymizedAt) throw new ContactOpError(422, 'Kontak yang sudah dianonimkan tidak bisa digabung')
  for (const k of IDENTITY) {
    if (target[k] && source[k] && target[k] !== source[k] && k !== 'email' && k !== 'visitorId') {
      throw new ContactOpError(409, 'Kedua kontak punya identitas berbeda di kanal yang sama (mis. dua nomor WA). Tidak bisa digabung.')
    }
  }
  const fill: Partial<Contact> = {}
  for (const k of IDENTITY) if (!target[k] && source[k]) Object.assign(fill, { [k]: source[k] })
  // Release unique identifiers on the source first, then give them to the target. Its personal
  // data is copied to the target below, so nothing personal stays on the soft-deleted row
  // (a later anonymize of the target must not miss a copy; litar M-3).
  await tx.update(schema.contacts).set({ name: null, email: null, notes: null, tags: [], phoneE164: null, igId: null, psid: null, visitorId: null, deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.contacts.id, source.id))
  const earliest = (a: Date | null, b: Date | null) => (a && b ? (a < b ? a : b) : a ?? b)
  await tx.update(schema.contacts).set({
    ...fill,
    name: target.name || source.name,
    notes: [target.notes, source.notes].filter(Boolean).join('\n\n') || null,
    tags: [...new Set([...target.tags, ...source.tags])].slice(0, 30),
    optInAt: earliest(target.optInAt, source.optInAt),
    optOutAt: earliest(target.optOutAt, source.optOutAt),
    updatedAt: new Date()
  }).where(eq(schema.contacts.id, target.id))

  const moved = {
    conversations: (await tx.update(schema.conversations).set({ contactId: target.id }).where(eq(schema.conversations.contactId, source.id)).returning({ id: schema.conversations.id })).length,
    leads: (await tx.update(schema.leads).set({ contactId: target.id }).where(eq(schema.leads.contactId, source.id)).returning({ id: schema.leads.id })).length,
    followups: (await tx.update(schema.followupTasks).set({ contactId: target.id }).where(eq(schema.followupTasks.contactId, source.id)).returning({ id: schema.followupTasks.id })).length
  }
  await tx.update(schema.activities).set({ objectId: target.id }).where(and(eq(schema.activities.objectType, 'contact'), eq(schema.activities.objectId, source.id)))
  await tx.update(schema.activities).set({ actorId: target.id }).where(and(eq(schema.activities.actorType, 'contact'), eq(schema.activities.actorId, source.id)))
  if (target.optOutAt === null && source.optOutAt) {
    await tx.update(schema.followupTasks).set({ status: 'cancelled', cancelReason: 'opt_out' })
      .where(and(eq(schema.followupTasks.contactId, target.id), eq(schema.followupTasks.status, 'scheduled')))
  }
  await tx.insert(schema.activities).values({
    workspaceId, actorType: 'user', actorId, verb: 'contact.merged', objectType: 'contact', objectId: target.id, meta: { sourceId: source.id, moved }
  })
  return moved
}

export const REDACTED = '[dihapus]'

/**
 * FR-CONT-06 (UU PDP): remove personal data but keep the rows, so statistics stay correct.
 * Returns media keys to delete from storage after commit.
 */
export async function anonymizeContact(tx: AppTx, workspaceId: string, contactId: string, actorId: string, suppressKey: string) {
  const [c] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, contactId)).for('update').limit(1)
  if (!c || c.deletedAt) throw new ContactOpError(404, 'Kontak tidak ditemukan')
  if (c.anonymizedAt) throw new ContactOpError(409, 'Kontak ini sudah dianonimkan')
  const now = new Date()
  // Raw provider payloads (webhook_events, no RLS) hold the same identifiers and message text.
  // Redact them for this workspace instead of deleting: the external id stays for idempotency.
  const ids = [c.phoneE164?.replace(/^\+/, ''), c.psid, c.igId].filter((v): v is string => !!v && v.length >= 6)
  for (const v of ids) {
    await tx.update(schema.webhookEvents).set({ payload: sql`'{"redacted":true}'::jsonb` })
      .where(and(eq(schema.webhookEvents.workspaceId, workspaceId), sql`${schema.webhookEvents.payload}::text like ${'%' + v.replace(/[%_\\]/g, '\\$&') + '%'}`))
  }
  // Remember (as keyed hashes only) who was erased, so an import cannot recreate them (litar L-IMP-3).
  const suppress = [
    ...(c.phoneE164 ? [suppressionHash(suppressKey, workspaceId, 'phone', c.phoneE164)] : []),
    ...(c.email ? [suppressionHash(suppressKey, workspaceId, 'email', c.email)] : [])
  ]
  if (suppress.length) await tx.insert(schema.contactSuppressions).values(suppress.map(hash => ({ workspaceId, hash }))).onConflictDoNothing()
  await tx.update(schema.contacts).set({
    name: null, phoneE164: null, email: null, igId: null, psid: null, visitorId: null, notes: null, tags: [],
    optOutAt: c.optOutAt ?? now, anonymizedAt: now, updatedAt: now
  }).where(eq(schema.contacts.id, c.id))

  const convIds = (await tx.select({ id: schema.conversations.id }).from(schema.conversations).where(eq(schema.conversations.contactId, c.id))).map(r => r.id)
  const leadIds = (await tx.select({ id: schema.leads.id }).from(schema.leads).where(eq(schema.leads.contactId, c.id))).map(r => r.id)
  let mediaKeys: string[] = []
  if (convIds.length) {
    mediaKeys = (await tx.select({ key: schema.messages.mediaKey }).from(schema.messages)
      .where(and(inArray(schema.messages.conversationId, convIds), isNotNull(schema.messages.mediaKey)))).map(r => r.key!).filter(Boolean)
    await tx.update(schema.messages).set({ body: REDACTED, mediaKey: null, mediaMime: null, mediaName: null, templateParams: null })
      .where(inArray(schema.messages.conversationId, convIds))
    await tx.update(schema.conversations).set({ status: 'closed', updatedAt: now }).where(inArray(schema.conversations.id, convIds))
    await tx.update(schema.aiRuns).set({ output: null }).where(inArray(schema.aiRuns.conversationId, convIds))
  }
  if (leadIds.length) {
    await tx.update(schema.leads).set({ title: 'Lead (data dihapus)', scoreReasons: null, tags: [], updatedAt: now }).where(inArray(schema.leads.id, leadIds))
    await tx.update(schema.aiRuns).set({ output: null }).where(inArray(schema.aiRuns.leadId, leadIds))
    // Form answers (Lead Ads, web form) live in activity meta.
    await tx.update(schema.activities).set({ meta: {} }).where(and(eq(schema.activities.objectType, 'lead'), inArray(schema.activities.objectId, leadIds), eq(schema.activities.verb, 'lead.form_submitted')))
  }
  await tx.update(schema.activities).set({ meta: {} }).where(and(eq(schema.activities.objectType, 'contact'), eq(schema.activities.objectId, c.id)))
  await tx.update(schema.activities).set({ meta: {} }).where(and(eq(schema.activities.actorType, 'contact'), eq(schema.activities.actorId, c.id)))
  await tx.update(schema.followupTasks).set({ status: 'cancelled', cancelReason: 'anonymized', message: null, note: null })
    .where(and(eq(schema.followupTasks.contactId, c.id), inArray(schema.followupTasks.status, ['scheduled'])))
  await tx.update(schema.followupTasks).set({ message: null, note: null }).where(eq(schema.followupTasks.contactId, c.id))
  await tx.insert(schema.activities).values({ workspaceId, actorType: 'user', actorId, verb: 'contact.anonymized', objectType: 'contact', objectId: c.id, meta: {} })
  return { mediaKeys, conversations: convIds.length, leads: leadIds.length }
}
