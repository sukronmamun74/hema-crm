import { randomUUID } from 'node:crypto'
import { parse } from 'csv-parse/sync'
import { and, eq, inArray, isNotNull, lte } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '../db/schema'
import type { ImportMapping } from '../db/schema'
import type { ServiceCtx } from './context'
import { inWorkspace } from './context'
import { toCsv } from './export'
import { normalizePhone } from './phone'
import { deleteObject, getObject, putObject } from './storage'
import { suppressionHash } from './suppression'

/** Contact import (Fase 5, security.md §17 SEC-IMP-*). */
export const IMPORT_LIMITS = { bytes: 5 * 1024 * 1024, rows: 10_000, columns: 50, cellChars: 1000 } as const
export const IMPORT_TTL_MS = 7 * 86_400_000
/** A job still "processing" after this is treated as dead (litar L-IMP-2). */
export const IMPORT_PROCESSING_MS = 60 * 60_000
const BATCH = 500

export class ImportFileError extends Error {}

/** Strict parse with hard limits (SEC-IMP-1/2). Returns header row + data rows. */
export function parseImportCsv(buf: Buffer): { headers: string[], rows: string[][] } {
  if (buf.length > IMPORT_LIMITS.bytes) throw new ImportFileError('File lebih dari 5 MB')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    throw new ImportFileError('File harus CSV dengan encoding UTF-8')
  }
  if (text.includes('\u0000')) throw new ImportFileError('File berisi karakter yang tidak diizinkan')
  text = text.replace(/^\uFEFF/, '')
  // Indonesian Excel saves "CSV" with semicolons; pick whichever splits the header row more.
  const firstLine = text.slice(0, text.search(/\r?\n|$/))
  const delimiter = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ','
  let records: string[][]
  try {
    records = parse(text, {
      delimiter, relax_column_count: true, skip_empty_lines: true, trim: true,
      to_line: IMPORT_LIMITS.rows + 50, max_record_size: IMPORT_LIMITS.cellChars * IMPORT_LIMITS.columns + 1000
    }) as string[][]
  } catch {
    throw new ImportFileError('Format CSV tidak bisa dibaca')
  }
  const [headers, ...rows] = records
  if (!headers?.length) throw new ImportFileError('File kosong')
  if (headers.length > IMPORT_LIMITS.columns) throw new ImportFileError(`Maksimal ${IMPORT_LIMITS.columns} kolom`)
  if (rows.length > IMPORT_LIMITS.rows) throw new ImportFileError(`Maksimal ${IMPORT_LIMITS.rows.toLocaleString('id-ID')} baris`)
  if (!rows.length) throw new ImportFileError('Tidak ada baris data')
  for (const r of [headers, ...rows]) {
    if (r.length > IMPORT_LIMITS.columns) throw new ImportFileError(`Maksimal ${IMPORT_LIMITS.columns} kolom`)
    if (r.some(c => c.length > IMPORT_LIMITS.cellChars)) throw new ImportFileError(`Isi sel maksimal ${IMPORT_LIMITS.cellChars} karakter`)
  }
  return { headers: headers.map((h, i) => h.slice(0, 80) || `Kolom ${i + 1}`), rows }
}

/** Guess a mapping from header names (the user confirms it). */
export function guessMapping(headers: string[]): ImportMapping {
  const m: ImportMapping = {}
  headers.forEach((h, i) => {
    const k = h.toLowerCase()
    if (m.name === undefined && /^(nama|name|nama lengkap|full ?name)$/.test(k)) m.name = i
    else if (m.phone === undefined && /(hp|phone|telepon|telp|wa|whatsapp|nomor|no\.? ?hp)/.test(k)) m.phone = i
    else if (m.email === undefined && /e-?mail/.test(k)) m.email = i
    else if (m.tags === undefined && /^(tag|tags|label)$/.test(k)) m.tags = i
    else if (m.notes === undefined && /(catatan|notes?|keterangan)/.test(k)) m.notes = i
  })
  return m
}

const email = z.email().max(200)
const LABEL_RE = /^[\p{L}\p{N} _-]{1,40}$/u
// Control characters (incl. bidi overrides) never belong in a name or a note.
const clean = (s: string | undefined, max: number) => (s ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

export type RowResult = { ok: true, contact: { name: string | null, phoneE164: string | null, email: string | null, tags: string[], notes: string | null } } | { ok: false, reason: string }

/** One row → contact fields, or why it cannot be imported (SEC-IMP-3/4). */
export function mapRow(row: string[], mapping: ImportMapping, defaultTag?: string | null): RowResult {
  const at = (f: keyof ImportMapping) => (mapping[f] === undefined ? undefined : row[mapping[f]!])
  const rawPhone = clean(at('phone'), 40)
  const rawEmail = clean(at('email'), 200).toLowerCase()
  const phoneE164 = rawPhone ? normalizePhone(rawPhone) : null
  if (rawPhone && !phoneE164) return { ok: false, reason: 'Nomor HP tidak valid' }
  if (rawEmail && !email.safeParse(rawEmail).success) return { ok: false, reason: 'Email tidak valid' }
  if (!phoneE164 && !rawEmail) return { ok: false, reason: 'Tidak ada nomor HP atau email' }
  const tags = [...new Set([
    ...clean(at('tags'), 400).split(/[,;|]/).map(t => t.trim()).filter(t => LABEL_RE.test(t)),
    ...(defaultTag ? [defaultTag] : [])
  ])].slice(0, 10)
  return {
    ok: true,
    contact: { name: clean(at('name'), 120) || null, phoneE164, email: rawEmail || null, tags, notes: clean(at('notes'), 1000) || null }
  }
}

/** Worker: create new contacts only; existing ones are never changed (SEC-IMP-5). */
export async function runImport(ctx: ServiceCtx, job: { importId: string, workspaceId: string }) {
  const { importId, workspaceId } = job
  const [imp] = await inWorkspace(ctx.db, workspaceId, tx => tx.select().from(schema.contactImports)
    .where(and(eq(schema.contactImports.id, importId), eq(schema.contactImports.workspaceId, workspaceId))).limit(1))
  // Idempotent: a retried job for a finished import does nothing (SEC-IMP-9).
  if (!imp || imp.status !== 'processing' || !imp.fileKey || !imp.mapping) return
  const fail = (error: string) => inWorkspace(ctx.db, workspaceId, tx => tx.update(schema.contactImports)
    .set({ status: 'failed', error, finishedAt: new Date() }).where(eq(schema.contactImports.id, importId)))
  const file = await getObject(ctx.config.storage, imp.fileKey)
  if (!file) return fail('File tidak ditemukan')
  let parsed: ReturnType<typeof parseImportCsv>
  try {
    parsed = parseImportCsv(file)
  } catch (err) {
    return fail(err instanceof ImportFileError ? err.message : 'File tidak bisa dibaca')
  }

  const failedRows: { line: number, reason: string, cells: string[] }[] = []
  const valid: { line: number, contact: Extract<RowResult, { ok: true }>['contact'], cells: string[] }[] = []
  const seenPhone = new Set<string>()
  const seenEmail = new Set<string>()
  let skipped = 0
  parsed.rows.forEach((cells, i) => {
    const r = mapRow(cells, imp.mapping!, imp.defaultTag)
    if (!r.ok) return void failedRows.push({ line: i + 2, reason: r.reason, cells })
    const dupe = (r.contact.phoneE164 && seenPhone.has(r.contact.phoneE164)) || (r.contact.email && seenEmail.has(r.contact.email))
    if (dupe) {
      skipped++
      return
    }
    if (r.contact.phoneE164) seenPhone.add(r.contact.phoneE164)
    if (r.contact.email) seenEmail.add(r.contact.email)
    valid.push({ line: i + 2, contact: r.contact, cells })
  })

  let created = 0
  for (let i = 0; i < valid.length; i += BATCH) {
    const chunk = valid.slice(i, i + BATCH)
    created += await inWorkspace(ctx.db, workspaceId, async (tx) => {
      const phones = chunk.map(c => c.contact.phoneE164).filter((p): p is string => !!p)
      const emails = chunk.map(c => c.contact.email).filter((e): e is string => !!e)
      // Existing contacts (including opted-out, anonymised or deleted ones) are left alone.
      // Anonymised (erased) people are matched by keyed hash only.
      const hashOf = (c: typeof chunk[number]) => [
        ...(c.contact.phoneE164 ? [suppressionHash(ctx.config.encryptionKey, workspaceId, 'phone', c.contact.phoneE164)] : []),
        ...(c.contact.email ? [suppressionHash(ctx.config.encryptionKey, workspaceId, 'email', c.contact.email)] : [])
      ]
      const allHashes = chunk.flatMap(hashOf)
      const suppressed = new Set(allHashes.length
        ? (await tx.select({ h: schema.contactSuppressions.hash }).from(schema.contactSuppressions)
            .where(and(eq(schema.contactSuppressions.workspaceId, workspaceId), inArray(schema.contactSuppressions.hash, allHashes)))).map(r => r.h)
        : [])
      const [byPhone, byEmail] = await Promise.all([
        phones.length ? tx.select({ v: schema.contacts.phoneE164 }).from(schema.contacts).where(and(eq(schema.contacts.workspaceId, workspaceId), inArray(schema.contacts.phoneE164, phones))) : [],
        emails.length ? tx.select({ v: schema.contacts.email }).from(schema.contacts).where(and(eq(schema.contacts.workspaceId, workspaceId), isNotNull(schema.contacts.email), inArray(schema.contacts.email, emails))) : []
      ])
      const knownPhone = new Set(byPhone.map(r => r.v))
      const knownEmail = new Set(byEmail.map(r => r.v))
      const fresh = chunk.filter(c => !hashOf(c).some(h => suppressed.has(h)) && !(c.contact.phoneE164 && knownPhone.has(c.contact.phoneE164)) && !(c.contact.email && knownEmail.has(c.contact.email)))
      skipped += chunk.length - fresh.length
      if (!fresh.length) return 0
      const rows = await tx.insert(schema.contacts).values(fresh.map(c => ({ workspaceId, ...c.contact })))
        .onConflictDoNothing().returning({ id: schema.contacts.id })
      skipped += fresh.length - rows.length
      return rows.length
    })
  }

  let reportKey: string | null = null
  if (failedRows.length) {
    reportKey = randomUUID()
    // toCsv() neutralises formula cells (SEC-IMP-7).
    await putObject(ctx.config.storage, reportKey, toCsv({ headers: ['Baris', 'Alasan', ...parsed.headers], rows: failedRows.map(f => [f.line, f.reason, ...f.cells]) }), 'text/csv')
  }
  await deleteObject(ctx.config.storage, imp.fileKey).catch(() => {})
  await inWorkspace(ctx.db, workspaceId, tx => tx.update(schema.contactImports).set({
    status: 'done', created, skipped, failed: failedRows.length, reportKey, fileKey: null, finishedAt: new Date(),
    expiresAt: new Date(Date.now() + IMPORT_TTL_MS)
  }).where(eq(schema.contactImports.id, importId)))
  ctx.log.info({ importId, workspaceId, created, skipped, failed: failedRows.length }, 'contact import done')
}

/** Delete expired upload files and failed-row reports (SEC-IMP-8). */
export async function expireImports(ctx: ServiceCtx) {
  const workspaces = await ctx.db.select({ id: schema.workspaces.id }).from(schema.workspaces)
  for (const ws of workspaces) {
    const keys = await inWorkspace(ctx.db, ws.id, async (tx) => {
      const due = await tx.select({ id: schema.contactImports.id, fileKey: schema.contactImports.fileKey, reportKey: schema.contactImports.reportKey })
        .from(schema.contactImports)
        .where(and(eq(schema.contactImports.workspaceId, ws.id), lte(schema.contactImports.expiresAt, new Date()), inArray(schema.contactImports.status, ['uploaded', 'done', 'failed'])))
        .for('update', { skipLocked: true })
      if (due.length) {
        await tx.update(schema.contactImports).set({ status: 'expired', fileKey: null, reportKey: null }).where(inArray(schema.contactImports.id, due.map(d => d.id)))
      }
      return due.flatMap(d => [d.fileKey, d.reportKey]).filter((k): k is string => !!k)
    })
    for (const k of keys) await deleteObject(ctx.config.storage, k).catch(() => {})
    // A crashed job must not keep the upload (PII) or block the next import forever.
    const stuck = await inWorkspace(ctx.db, ws.id, async (tx) => {
      const rows = await tx.select({ id: schema.contactImports.id, fileKey: schema.contactImports.fileKey }).from(schema.contactImports)
        .where(and(eq(schema.contactImports.workspaceId, ws.id), eq(schema.contactImports.status, 'processing'), lte(schema.contactImports.expiresAt, new Date())))
        .for('update', { skipLocked: true })
      if (rows.length) {
        await tx.update(schema.contactImports).set({ status: 'failed', error: 'Import terhenti, silakan unggah ulang', fileKey: null, finishedAt: new Date(), expiresAt: new Date(Date.now() + IMPORT_TTL_MS) })
          .where(inArray(schema.contactImports.id, rows.map(r => r.id)))
      }
      return rows.map(r => r.fileKey).filter((k): k is string => !!k)
    })
    for (const k of stuck) await deleteObject(ctx.config.storage, k).catch(() => {})
  }
}

/** Called by the worker when the last attempt failed (litar L-IMP-2). */
export async function failImport(ctx: ServiceCtx, job: { importId: string, workspaceId: string }) {
  const keys = await inWorkspace(ctx.db, job.workspaceId, async (tx) => {
    const [row] = await tx.select({ fileKey: schema.contactImports.fileKey }).from(schema.contactImports)
      .where(and(eq(schema.contactImports.id, job.importId), eq(schema.contactImports.workspaceId, job.workspaceId), eq(schema.contactImports.status, 'processing')))
      .for('update').limit(1)
    if (!row) return []
    await tx.update(schema.contactImports).set({ status: 'failed', error: 'Import gagal diproses, silakan coba lagi', fileKey: null, finishedAt: new Date(), expiresAt: new Date(Date.now() + IMPORT_TTL_MS) })
      .where(eq(schema.contactImports.id, job.importId))
    return row.fileKey ? [row.fileKey] : []
  })
  for (const k of keys) await deleteObject(ctx.config.storage, k).catch(() => {})
}
