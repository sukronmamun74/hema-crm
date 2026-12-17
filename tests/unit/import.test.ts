import { describe, expect, it } from 'vitest'
import { IMPORT_LIMITS, guessMapping, mapRow, parseImportCsv } from '../../server/services/import'
import { toCsv } from '../../server/services/export'

const csv = (s: string) => Buffer.from(s, 'utf8')

describe('CSV parsing limits (SEC-IMP-1/2)', () => {
  it('reads comma and semicolon files, with BOM', () => {
    expect(parseImportCsv(csv('Nama,HP\nSari,0812\n'))).toEqual({ headers: ['Nama', 'HP'], rows: [['Sari', '0812']] })
    expect(parseImportCsv(csv('\uFEFFNama;HP\n"Budi; Jr";0813\n')).rows).toEqual([['Budi; Jr', '0813']])
  })
  it('refuses non-UTF-8, NUL, empty and oversized input', () => {
    expect(() => parseImportCsv(Buffer.from([0x4e, 0x61, 0xff, 0xfe, 0x0a]))).toThrow(/UTF-8/)
    expect(() => parseImportCsv(csv('a,b\n1,\u00002\n'))).toThrow(/tidak diizinkan/)
    expect(() => parseImportCsv(csv('a,b\n'))).toThrow(/Tidak ada baris/)
    expect(() => parseImportCsv(Buffer.alloc(IMPORT_LIMITS.bytes + 1, 'a'))).toThrow(/5 MB/)
    expect(() => parseImportCsv(csv(`${Array.from({ length: 51 }, (_, i) => `c${i}`).join(',')}\n1\n`))).toThrow(/50 kolom/)
    expect(() => parseImportCsv(csv(`a\n${'x'.repeat(1001)}\n`))).toThrow(/1000 karakter/)
    expect(() => parseImportCsv(csv(`a\n${'1\n'.repeat(IMPORT_LIMITS.rows + 1)}`))).toThrow(/baris/)
  })
})

describe('row mapping (SEC-IMP-3/4)', () => {
  const m = { name: 0, phone: 1, email: 2, tags: 3 }
  it('normalises phone and email, filters tags', () => {
    const r = mapRow(['  Sari\u202E Dewi ', '0812-3456-7890', 'Sari@Example.COM', 'vip, <script>, langganan'], m, 'import')
    expect(r).toEqual({ ok: true, contact: { name: 'Sari Dewi', phoneE164: '+6281234567890', email: 'sari@example.com', tags: ['vip', 'langganan', 'import'], notes: null } })
  })
  it('explains rejected rows', () => {
    expect(mapRow(['A', '123', '', ''], m)).toEqual({ ok: false, reason: 'Nomor HP tidak valid' })
    expect(mapRow(['A', '', 'bukan-email', ''], m)).toEqual({ ok: false, reason: 'Email tidak valid' })
    expect(mapRow(['A', '', '', ''], m)).toEqual({ ok: false, reason: 'Tidak ada nomor HP atau email' })
  })
  it('guesses common Indonesian headers', () => {
    expect(guessMapping(['Nama', 'No HP', 'Email', 'Catatan'])).toEqual({ name: 0, phone: 1, email: 2, notes: 3 })
  })
  it('failed-row report neutralises spreadsheet formulas (SEC-IMP-7)', () => {
    const out = toCsv({ headers: ['Baris', 'Alasan', 'Nama'], rows: [[2, 'x', '=HYPERLINK("http://evil")']] }).toString('utf8')
    expect(out).not.toMatch(/,=HYPERLINK/)
  })
})
