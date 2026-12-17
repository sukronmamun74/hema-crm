import { randomUUID } from 'node:crypto'
import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm'
import ExcelJS from 'exceljs'
import { stringify } from 'csv-stringify/sync'
import * as schema from '../db/schema'
import { can } from '../../shared/utils/permissions'
import type { ServiceCtx } from './context'
import { inWorkspace } from './context'
import { deleteObject, putObject } from './storage'
import type { ExportJob } from './queues'

export const EXPORT_MAX_ROWS = 50_000
export const EXPORT_TTL_MS = 60 * 60_000

type Cell = string | number | null
interface Table { headers: string[], rows: Cell[][] }

/** SEC-IN-6: a text cell starting with = + - @ (or tab/CR) is prefixed with ' so spreadsheets never run it. */
export function safeCell(v: unknown): Cell {
  if (v == null) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (v instanceof Date) return wib(v)
  const s = String(v)
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
}

/** Timestamps are exported in WIB, as "YYYY-MM-DD HH:MM". */
export function wib(d: Date | string | null | undefined) {
  if (!d) return null
  const t = new Date(typeof d === 'string' ? d : d.getTime())
  return new Date(t.getTime() + 7 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')
}

export function toCsv(t: Table) {
  // BOM so Excel opens UTF-8 (names with accents, emoji) correctly.
  return Buffer.from('\uFEFF' + stringify([t.headers.map(safeCell), ...t.rows.map(r => r.map(safeCell))]), 'utf8')
}

export async function toXlsx(t: Table, sheet: string) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'HEMA CRM'
  const ws = wb.addWorksheet(sheet)
  ws.addRow(t.headers.map(safeCell)).font = { bold: true }
  for (const r of t.rows) ws.addRow(r.map(safeCell))
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  return Buffer.from(await wb.xlsx.writeBuffer())
}

type Tx = Parameters<Parameters<typeof inWorkspace>[2]>[0]

async function buildTable(tx: Tx, kind: typeof schema.EXPORT_KINDS[number], from: Date | null, to: Date | null): Promise<Table> {
  const range = (col: Parameters<typeof gte>[0]) => and(from ? gte(col, from) : undefined, to ? lte(col, to) : undefined)
  const s = schema
  if (kind === 'leads') {
    const rows = await tx.select({
      id: s.leads.id, createdAt: s.leads.createdAt, title: s.leads.title, product: s.leads.product, name: s.contacts.name, phone: s.contacts.phoneE164,
      email: s.contacts.email, stage: s.stages.name, status: s.leads.status, value: s.leads.valueIdr, owner: s.users.name, source: s.leads.source,
      lostReason: s.leads.lostReason, closedAt: s.leads.closedAt, tags: s.leads.tags, score: s.leads.score
    }).from(s.leads)
      .innerJoin(s.contacts, eq(s.contacts.id, s.leads.contactId))
      .innerJoin(s.stages, eq(s.stages.id, s.leads.stageId))
      .leftJoin(s.users, eq(s.users.id, s.leads.ownerId))
      .where(and(sql`${s.leads.deletedAt} is null`, range(s.leads.createdAt)))
      .orderBy(s.leads.createdAt).limit(EXPORT_MAX_ROWS)
    return {
      headers: ['ID', 'Dibuat (WIB)', 'Judul', 'Produk', 'Nama', 'Telepon', 'Email', 'Tahap', 'Status', 'Nilai (Rp)', 'Penanggung jawab', 'Sumber', 'Kampanye', 'ID iklan', 'Skor', 'Alasan gagal', 'Ditutup (WIB)', 'Tag'],
      rows: rows.map((r) => {
        const src = (r.source ?? {}) as { channel?: string, ads?: { campaignName?: string, adId?: string } | null }
        return [r.id, wib(r.createdAt), r.title, r.product, r.name, r.phone, r.email, r.stage, r.status, r.value, r.owner, src.channel ?? null, src.ads?.campaignName ?? null, src.ads?.adId ?? null, r.score, r.lostReason, wib(r.closedAt), r.tags.join(', ')]
      })
    }
  }
  if (kind === 'contacts') {
    const rows = await tx.select().from(s.contacts).where(and(sql`${s.contacts.deletedAt} is null`, range(s.contacts.createdAt))).orderBy(s.contacts.createdAt).limit(EXPORT_MAX_ROWS)
    return {
      headers: ['ID', 'Dibuat (WIB)', 'Nama', 'Telepon', 'Email', 'Instagram', 'Messenger', 'Chat website', 'Tag', 'Opt-in (WIB)', 'Opt-out (WIB)', 'Dianonimkan'],
      rows: rows.map(r => [r.id, wib(r.createdAt), r.name, r.phoneE164, r.email, r.igId ? 'ya' : null, r.psid ? 'ya' : null, r.visitorId ? 'ya' : null, r.tags.join(', '), wib(r.optInAt), wib(r.optOutAt), r.anonymizedAt ? 'ya' : null])
    }
  }
  if (kind === 'conversations') {
    // Without message bodies (FR-RPT-13): counts only.
    const rows = await tx.select({
      id: s.conversations.id, createdAt: s.conversations.createdAt, channel: s.conversations.channel, status: s.conversations.status, mode: s.conversations.mode,
      name: s.contacts.name, phone: s.contacts.phoneE164, assignee: s.users.name, lastMessageAt: s.conversations.lastMessageAt,
      msgsIn: sql<number>`(select count(*)::int from messages m where m.conversation_id = ${s.conversations.id} and m.direction = 'in')`,
      msgsOut: sql<number>`(select count(*)::int from messages m where m.conversation_id = ${s.conversations.id} and m.direction = 'out' and not m.is_internal_note)`
    }).from(s.conversations)
      .innerJoin(s.contacts, eq(s.contacts.id, s.conversations.contactId))
      .leftJoin(s.users, eq(s.users.id, s.conversations.assigneeId))
      .where(range(s.conversations.createdAt)).orderBy(s.conversations.createdAt).limit(EXPORT_MAX_ROWS)
    return {
      headers: ['ID', 'Dibuat (WIB)', 'Kanal', 'Status', 'Mode', 'Nama', 'Telepon', 'CS', 'Pesan terakhir (WIB)', 'Pesan masuk', 'Pesan keluar'],
      rows: rows.map(r => [r.id, wib(r.createdAt), r.channel, r.status, r.mode, r.name, r.phone, r.assignee, wib(r.lastMessageAt), r.msgsIn, r.msgsOut])
    }
  }
  if (kind === 'followups') {
    const rows = await tx.select({
      id: s.followupTasks.id, dueAt: s.followupTasks.dueAt, kind: s.followupTasks.kind, status: s.followupTasks.status, step: s.followupTasks.step,
      name: s.contacts.name, phone: s.contacts.phoneE164, assignee: s.users.name, sentAt: s.followupTasks.sentAt, repliedAt: s.followupTasks.repliedAt,
      cancelReason: s.followupTasks.cancelReason, rule: s.followupRules.name
    }).from(s.followupTasks)
      .innerJoin(s.contacts, eq(s.contacts.id, s.followupTasks.contactId))
      .leftJoin(s.users, eq(s.users.id, s.followupTasks.assigneeId))
      .leftJoin(s.followupRules, eq(s.followupRules.id, s.followupTasks.ruleId))
      .where(range(s.followupTasks.dueAt)).orderBy(s.followupTasks.dueAt).limit(EXPORT_MAX_ROWS)
    return {
      headers: ['ID', 'Jatuh tempo (WIB)', 'Jenis', 'Status', 'Aturan', 'Langkah', 'Nama', 'Telepon', 'CS', 'Terkirim (WIB)', 'Dibalas (WIB)', 'Alasan batal'],
      rows: rows.map(r => [r.id, wib(r.dueAt), r.kind, r.status, r.rule, r.step + 1, r.name, r.phone, r.assignee, wib(r.sentAt), wib(r.repliedAt), r.cancelReason])
    }
  }
  const rows = await tx.select({
    id: s.aiRuns.id, createdAt: s.aiRuns.createdAt, agent: s.aiRuns.agent, status: s.aiRuns.status, model: s.aiRuns.model, version: s.aiRuns.promptVersion,
    input: s.aiRuns.inputTokens, output: s.aiRuns.outputTokens, cacheRead: s.aiRuns.cacheReadTokens, cost: s.aiRuns.costUsd, confidence: s.aiRuns.confidence,
    handoff: s.aiRuns.handoff, latency: s.aiRuns.latencyMs, used: s.aiRuns.usedAt, edited: s.aiRuns.edited
  }).from(s.aiRuns).where(range(s.aiRuns.createdAt)).orderBy(s.aiRuns.createdAt).limit(EXPORT_MAX_ROWS)
  return {
    headers: ['ID', 'Waktu (WIB)', 'Agen', 'Status', 'Model', 'Versi prompt', 'Token masuk', 'Token keluar', 'Token cache', 'Biaya (USD)', 'Keyakinan', 'Handoff', 'Latensi (ms)', 'Dipakai CS', 'Diedit'],
    rows: rows.map(r => [r.id, wib(r.createdAt), r.agent, r.status, r.model, r.version, r.input, r.output, r.cacheRead, r.cost, r.confidence, r.handoff ? 'ya' : 'tidak', r.latency, r.used ? 'ya' : null, r.edited == null ? null : r.edited ? 'ya' : 'tidak'])
  }
}

const SHEET: Record<string, string> = { leads: 'Lead', contacts: 'Kontak', conversations: 'Percakapan', followups: 'Follow-up', ai_runs: 'AI' }

/** Worker: build the file, store it under a random key, mark ready for 1 hour. */
export async function runExport(ctx: ServiceCtx, job: ExportJob) {
  const ex = await inWorkspace(ctx.db, job.workspaceId, async (tx) => {
    const [row] = await tx.select().from(schema.dataExports).where(eq(schema.dataExports.id, job.exportId)).limit(1)
    if (!row || row.status !== 'queued') return null
    // Permission is re-checked at run time: the requester may have been removed meanwhile.
    const [u] = await tx.select({ role: schema.users.role, active: schema.users.active }).from(schema.users)
      .where(and(eq(schema.users.id, row.requestedBy), eq(schema.users.workspaceId, job.workspaceId), isNull(schema.users.deletedAt))).limit(1)
    if (!u?.active || !can(u.role, 'data:export')) {
      await tx.update(schema.dataExports).set({ status: 'failed', error: 'not_allowed' }).where(eq(schema.dataExports.id, row.id))
      return null
    }
    await tx.update(schema.dataExports).set({ status: 'running' }).where(eq(schema.dataExports.id, row.id))
    return row
  })
  if (!ex) return
  try {
    const table = await inWorkspace(ctx.db, job.workspaceId, tx => buildTable(tx, ex.kind, ex.filters.from ? new Date(ex.filters.from) : null, ex.filters.to ? new Date(ex.filters.to) : null))
    const data = ex.format === 'xlsx' ? await toXlsx(table, SHEET[ex.kind] ?? 'Data') : toCsv(table)
    const key = randomUUID()
    await putObject(ctx.config.storage, key, data, ex.format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv')
    await inWorkspace(ctx.db, job.workspaceId, tx => tx.update(schema.dataExports).set({
      status: 'ready', fileKey: key, rowCount: table.rows.length, expiresAt: new Date(Date.now() + EXPORT_TTL_MS)
    }).where(eq(schema.dataExports.id, ex.id)))
  } catch (err) {
    ctx.log.warn({ err: (err as Error).message, exportId: ex.id }, 'export failed')
    await inWorkspace(ctx.db, job.workspaceId, tx => tx.update(schema.dataExports).set({ status: 'failed', error: 'build_failed' }).where(eq(schema.dataExports.id, ex.id)))
  }
}

/** Hourly: delete expired export files. Runs without a workspace context, via the owner-run function. */
export async function expireExports(ctx: ServiceCtx) {
  const rows = await ctx.db.execute(sql`select * from expire_data_exports()`) as unknown as { file_key: string | null }[]
  for (const r of rows) if (r.file_key) await deleteObject(ctx.config.storage, r.file_key).catch(() => {})
  return rows.length
}
