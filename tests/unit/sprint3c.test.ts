import { describe, expect, it } from 'vitest'
import { safeCell, toCsv, toXlsx, wib } from '../../server/services/export'
import { isBusinessOpen } from '../../server/services/hours'
import { workspaceSettingsSchema } from '../../shared/schemas/settings'
import { reportQuerySchema } from '../../shared/schemas/reports'
import { contactAnonymizeSchema, contactMergeSchema } from '../../shared/schemas/crm'
import { exportCreateSchema } from '../../shared/schemas/export'

describe('export cells (SEC-IN-6)', () => {
  it('neutralises formula prefixes', () => {
    for (const s of ['=1+1', '+62812', '-2', '@SUM(A1)', '\tx', '\rx']) expect(safeCell(s)).toBe(`'${s}`)
    expect(safeCell('Halo =1')).toBe('Halo =1')
    expect(safeCell(42)).toBe(42)
    expect(safeCell(Number.NaN)).toBeNull()
    expect(safeCell(null)).toBeNull()
  })
  it('writes CSV with BOM, quoting and escaped cells', () => {
    const out = toCsv({ headers: ['a', 'b'], rows: [['=HYPERLINK("x")', 'koma, kutip "q"']] }).toString('utf8')
    expect(out.startsWith('\uFEFF')).toBe(true)
    expect(out).toContain('"\'=HYPERLINK(""x"")"')
    expect(out).toContain('"koma, kutip ""q"""')
  })
  it('builds an XLSX workbook (exceljs with overridden deps)', async () => {
    const buf = await toXlsx({ headers: ['a'], rows: [['=1+1'], [2]] }, 'Data')
    expect(buf.subarray(0, 2).toString()).toBe('PK')
  })
  it('formats timestamps in WIB', () => {
    expect(wib('2026-12-16T20:30:00Z')).toBe('2026-12-17 03:30')
  })
})

describe('business hours', () => {
  const week = [null, ...Array(5).fill({ open: '08:00', close: '17:00' }), { open: '08:00', close: '12:00' }]
  it('is always open without hours', () => {
    expect(isBusinessOpen({}, new Date('2026-12-20T15:00:00Z'))).toBe(true)
  })
  it('uses WIB weekday and time', () => {
    // Thu 2026-12-17 09:00 WIB = 02:00Z
    expect(isBusinessOpen({ businessHours: week }, new Date('2026-12-17T02:00:00Z'))).toBe(true)
    // Thu 17:00 WIB (close is exclusive)
    expect(isBusinessOpen({ businessHours: week }, new Date('2026-12-17T10:00:00Z'))).toBe(false)
    // Sun closed
    expect(isBusinessOpen({ businessHours: week }, new Date('2026-12-20T03:00:00Z'))).toBe(false)
    // Wed 23:30Z is Thu 06:30 WIB, before opening
    expect(isBusinessOpen({ businessHours: week }, new Date('2026-12-16T23:30:00Z'))).toBe(false)
  })
  it('treats holidays as closed', () => {
    expect(isBusinessOpen({ holidays: ['2026-12-17'] }, new Date('2026-12-17T02:00:00Z'))).toBe(false)
  })
})

describe('settings and report schemas', () => {
  it('accepts a partial SLA map and rejects bad values', () => {
    expect(workspaceSettingsSchema.safeParse({ slaMinutes: { whatsapp: 10 } }).success).toBe(true)
    expect(workspaceSettingsSchema.safeParse({ slaMinutes: { whatsapp: 0 } }).success).toBe(false)
    expect(workspaceSettingsSchema.safeParse({ slaMinutes: { email: 5 } }).success).toBe(false)
    expect(workspaceSettingsSchema.safeParse({ businessHours: [{ open: '08:00', close: '17:00' }] }).success).toBe(false)
  })
  it('validates report ranges', () => {
    expect(reportQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-17' }).success).toBe(true)
    expect(reportQuerySchema.safeParse({ from: '2026-12-17', to: '2026-12-01' }).success).toBe(false)
    expect(reportQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-17' }).success).toBe(false)
    expect(reportQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-17', channel: 'sms' }).success).toBe(false)
    expect(reportQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success).toBe(false)
  })
  it('requires explicit confirmation for anonymize and distinct ids for merge', () => {
    expect(contactAnonymizeSchema.safeParse({ confirm: 'hapus' }).success).toBe(false)
    expect(contactAnonymizeSchema.safeParse({ confirm: 'HAPUS', totpCode: '123456' }).success).toBe(true)
    // Step-up: a 6-digit 2FA code is required.
    expect(contactAnonymizeSchema.safeParse({ confirm: 'HAPUS' }).success).toBe(false)
    expect(contactAnonymizeSchema.safeParse({ confirm: 'HAPUS', totpCode: '12345a' }).success).toBe(false)
    expect(contactMergeSchema.safeParse({ sourceId: 'x' }).success).toBe(false)
  })
  it('rejects unknown export kinds and extra fields', () => {
    expect(exportCreateSchema.safeParse({ kind: 'leads', format: 'csv', totpCode: '123456' }).success).toBe(true)
    expect(exportCreateSchema.safeParse({ kind: 'leads', format: 'csv' }).success).toBe(false)
    expect(exportCreateSchema.safeParse({ kind: 'users', format: 'csv', totpCode: '123456' }).success).toBe(false)
    expect(exportCreateSchema.safeParse({ kind: 'leads', format: 'csv', where: '1=1' }).success).toBe(false)
  })
})
