import { describe, expect, it } from 'vitest'
import { DEFAULT_BOOKING, candidateSlots, slotRejection, zonedToUtc } from '../../server/services/bookings'
import { BOOKING_TRANSITIONS } from '../../shared/schemas/booking'
import { bookingSettingsSchema } from '../../shared/schemas/settings'
import { BOOKING_TOOLS, bookingRef } from '../../server/services/ai/booking-tools'
import { checkDraft } from '../../server/services/ai/guardrails'

const cfg = { ...DEFAULT_BOOKING, enabled: true, slotMinutes: 60, leadTimeHours: 2, horizonDays: 14 }
const hours = { businessHours: [null, ...Array.from({ length: 6 }, () => ({ open: '09:00', close: '17:00' }))] } // closed Sunday
// Thursday 17 Dec 2026, 08:00 WIB
const now = new Date('2026-12-17T01:00:00Z')

describe('timezone conversion (SEC-BKG-7)', () => {
  it('WIB wall clock to UTC', () => {
    expect(zonedToUtc('2026-12-18', '09:00', 'Asia/Jakarta').toISOString()).toBe('2026-12-18T02:00:00.000Z')
    expect(zonedToUtc('2026-12-18', '00:30', 'Asia/Jakarta').toISOString()).toBe('2026-12-17T17:30:00.000Z')
  })
  it('other Indonesian zones', () => {
    expect(zonedToUtc('2026-12-18', '09:00', 'Asia/Makassar').toISOString()).toBe('2026-12-18T01:00:00.000Z')
    expect(zonedToUtc('2026-12-18', '09:00', 'Asia/Jayapura').toISOString()).toBe('2026-12-18T00:00:00.000Z')
  })
})

describe('candidate slots', () => {
  it('grid inside business hours, after the lead time', () => {
    // 08:00 now + 2 h lead time → first slot 10:00; last slot ends at 17:00.
    expect(candidateSlots(hours, cfg, '2026-12-17', now)).toEqual(['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'])
    expect(candidateSlots(hours, cfg, '2026-12-18', now)).toHaveLength(8)
  })
  it('respects 30-minute slots', () => {
    expect(candidateSlots(hours, { ...cfg, slotMinutes: 30 }, '2026-12-18', now)).toHaveLength(16)
  })
  it('closed days, holidays, past days and beyond the horizon give nothing', () => {
    expect(candidateSlots(hours, cfg, '2026-12-20', now)).toEqual([]) // Sunday
    expect(candidateSlots({ ...hours, holidays: ['2026-12-25'] }, cfg, '2026-12-25', now)).toEqual([])
    expect(candidateSlots(hours, cfg, '2026-12-16', now)).toEqual([])
    expect(candidateSlots(hours, cfg, '2027-01-05', now)).toEqual([])
    expect(candidateSlots(hours, { ...cfg, enabled: false }, '2026-12-18', now)).toEqual([])
  })
  it('falls back to 08:00–20:00 without business hours', () => {
    expect(candidateSlots({}, cfg, '2026-12-18', now)[0]).toBe('08:00')
    expect(candidateSlots({}, cfg, '2026-12-18', now).at(-1)).toBe('19:00')
  })
  it('the date line: late evening WIB still counts as the same WIB day', () => {
    // 16:30 UTC = 23:30 WIB on the 17th; the 18th is "tomorrow", fully open.
    expect(candidateSlots({}, cfg, '2026-12-18', new Date('2026-12-17T16:30:00Z'))).toHaveLength(12)
  })
})

describe('slot rejection', () => {
  it('accepts a valid slot', () => expect(slotRejection(hours, cfg, '2026-12-18', '09:00', now)).toBeNull())
  it('explains why a slot is refused', () => {
    expect(slotRejection(hours, cfg, '2026-12-17', '07:00', now)).toBe('past')
    expect(slotRejection(hours, cfg, '2026-12-17', '09:00', now)).toBe('too_soon')
    expect(slotRejection(hours, cfg, '2027-02-01', '09:00', now)).toBe('too_far')
    expect(slotRejection(hours, cfg, '2026-12-20', '09:00', now)).toBe('closed')
    expect(slotRejection(hours, cfg, '2026-12-18', '09:30', now)).toBe('not_on_grid')
    expect(slotRejection(hours, cfg, '2026-12-18', '17:00', now)).toBe('not_on_grid')
    expect(slotRejection(hours, cfg, '2026-12-18', '9:00', now)).toBe('bad_input')
    expect(slotRejection(hours, cfg, '2026-13-40', '09:00', now)).toBe('bad_input')
    expect(slotRejection(hours, { ...cfg, enabled: false }, '2026-12-18', '09:00', now)).toBe('disabled')
  })
})

describe('booking rules shared with the UI', () => {
  it('closed bookings stay closed (SEC-BKG-9)', () => {
    for (const s of ['cancelled', 'done', 'no_show'] as const) expect(BOOKING_TRANSITIONS[s]).toEqual([])
    expect(BOOKING_TRANSITIONS.pending).not.toContain('done')
  })
  it('settings are bounded', () => {
    const ok = { ...DEFAULT_BOOKING, enabled: true }
    expect(bookingSettingsSchema.safeParse(ok).success).toBe(true)
    expect(bookingSettingsSchema.safeParse({ ...ok, slotMinutes: 5 }).success).toBe(false)
    expect(bookingSettingsSchema.safeParse({ ...ok, capacity: 1000 }).success).toBe(false)
    expect(bookingSettingsSchema.safeParse({ ...ok, aiDailyCap: 0 }).success).toBe(false)
    expect(bookingSettingsSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false)
  })
})

describe('AI booking tools', () => {
  it('take no workspace or contact argument (SEC-BKG-1)', () => {
    for (const t of BOOKING_TOOLS) {
      expect(t.strict).toBe(true)
      const props = Object.keys((t.input_schema as { properties: object }).properties)
      expect(props.some(p => /workspace|contact|conversation|status/i.test(p))).toBe(false)
    }
  })
  it('the booking reference in a reply does not trip the number guard', () => {
    const ref = bookingRef('01a28373-89db-755d-81ce-5a6757cf6ee7')
    expect(ref).toBe('BK-CF6EE7')
    const reply = `Siap Kak, jadwal bekam besok jam 08:00 sudah kami catat (kode ${ref}). Tim kami akan konfirmasi ulang ya`
    expect(checkDraft(reply, '', [])).toEqual([])
    // Even an all-digit tail stays well below a phone/account-number length.
    expect(bookingRef('00000000-0000-7000-8000-000000123456')).toBe('BK-123456')
  })
})
