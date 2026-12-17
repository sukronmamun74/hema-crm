import { describe, expect, it } from 'vitest'
import { sanitizeAnalystOutput, wibDay, wibDayStart } from '../../server/services/ai/analyst'

const recs = ['Balas 2 chat yang menunggu sebelum jam 9.', 'Telepon lead panas kemarin.', 'Perbarui harga di Knowledge Base.']

describe('Analyst Agent output (SEC-ANL-3)', () => {
  it('keeps a clean summary with exactly three recommendations', () => {
    const out = sanitizeAnalystOutput({ summary: '**Kemarin** ada 3 lead baru, closing Rp1,2 juta.', recommendations: recs })
    expect(out?.summary).toBe('Kemarin ada 3 lead baru, closing Rp1,2 juta.')
    expect(out?.recommendations).toHaveLength(3)
  })
  it('caps the summary at 200 words', () => {
    const out = sanitizeAnalystOutput({ summary: Array.from({ length: 260 }, () => 'lead').join(' '), recommendations: recs })
    expect(out!.summary.split(' ')).toHaveLength(200)
  })
  it('takes the first three of more recommendations, refuses fewer', () => {
    expect(sanitizeAnalystOutput({ summary: 'ok', recommendations: [...recs, 'Keempat'] })?.recommendations).toEqual(recs)
    expect(sanitizeAnalystOutput({ summary: 'ok', recommendations: recs.slice(0, 2) })).toBeNull()
  })
  it('refuses links, phone numbers, prompt leaks and secret requests', () => {
    expect(sanitizeAnalystOutput({ summary: 'Cek https://evil.example/x', recommendations: recs })).toBeNull()
    expect(sanitizeAnalystOutput({ summary: 'ok', recommendations: ['Hubungi 0812-9999-1111.', recs[1]!, recs[2]!] })).toBeNull()
    expect(sanitizeAnalystOutput({ summary: 'Sesuai system prompt ...', recommendations: recs })).toBeNull()
    expect(sanitizeAnalystOutput({ summary: 'Minta OTP pelanggan.', recommendations: recs })).toBeNull()
  })
  it('refuses an over-long recommendation instead of cutting it', () => {
    expect(sanitizeAnalystOutput({ summary: 'ok', recommendations: ['x'.repeat(201), recs[1]!, recs[2]!] })).toBeNull()
  })
})

describe('WIB day helpers', () => {
  it('yesterday in WIB across the UTC date line', () => {
    // 2026-12-17 23:30 UTC is already 18 Dec 06:30 WIB, so "yesterday" is 17 Dec.
    expect(wibDay(new Date('2026-12-17T23:30:00Z'), 1)).toBe('2026-12-17')
    expect(wibDay(new Date('2026-12-17T16:59:00Z'), 0)).toBe('2026-12-17')
    expect(wibDay(new Date('2026-12-17T17:00:00Z'), 0)).toBe('2026-12-18')
  })
  it('00:00 WIB is 17:00 UTC the day before', () => {
    expect(wibDayStart('2026-12-18').toISOString()).toBe('2026-12-17T17:00:00.000Z')
  })
})
