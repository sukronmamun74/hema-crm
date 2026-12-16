import { describe, expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { normalizePhone, waId } from '../../server/services/phone'
import { fillVariables, isOptOutMessage, isWindowOpen } from '../../server/services/window'
import { sniffMime } from '../../server/services/storage'
import { parseWhatsAppPayload } from '../../server/services/whatsapp/payload'
import { intoSendWindow } from '../../server/services/followup'
import { safeEqual } from '../../server/utils/crypto'

describe('normalizePhone', () => {
  it.each([
    ['0812-3456-7890', '+6281234567890'],
    ['6281234567890', '+6281234567890'],
    ['+62 812 3456 7890', '+6281234567890']
  ])('%s → %s', (input, out) => expect(normalizePhone(input)).toBe(out))
  it('rejects junk and oversize input', () => {
    expect(normalizePhone('hello')).toBeNull()
    expect(normalizePhone('123')).toBeNull()
    expect(normalizePhone('0'.repeat(40))).toBeNull()
    expect(normalizePhone(null)).toBeNull()
  })
  it('waId strips +', () => expect(waId('+6281234567890')).toBe('6281234567890'))
})

describe('opt-out and 24 h window', () => {
  it('only whole-message keywords opt out', () => {
    expect(isOptOutMessage(' Stop ')).toBe(true)
    expect(isOptOutMessage('BERHENTI!')).toBe(true)
    expect(isOptOutMessage('tolong stop dulu')).toBe(false)
    expect(isOptOutMessage('')).toBe(false)
  })
  it('window closes after 24 h', () => {
    const now = new Date('2026-12-16T10:00:00Z')
    expect(isWindowOpen(new Date('2026-12-15T10:00:01Z'), now)).toBe(true)
    expect(isWindowOpen(new Date('2026-12-15T10:00:00Z'), now)).toBe(false)
    expect(isWindowOpen(null, now)).toBe(false)
  })
})

describe('fillVariables', () => {
  it('fills and falls back', () => {
    expect(fillVariables('Halo {{nama}}, saya {{cs}}', { nama: 'Sari', cs: 'Rina' })).toBe('Halo Sari, saya Rina')
    expect(fillVariables('Halo {{nama}}', { nama: ' ' })).toBe('Halo Kak')
  })
  it('never expands a variable a second time', () => {
    expect(fillVariables('{{nama}} / {{cs}}', { nama: '{{cs}}', cs: 'X' })).toBe('{{cs}} / X')
  })
})

describe('sniffMime', () => {
  it('detects by magic bytes, not declared type', () => {
    expect(sniffMime(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), 'application/pdf')).toBe('image/jpeg')
    expect(sniffMime(Buffer.from('%PDF-1.7'), 'image/png')).toBe('application/pdf')
  })
  it('rejects HTML/script disguised as image', () => {
    expect(sniffMime(Buffer.from('<svg onload=alert(1)>'), 'image/svg+xml')).toBeNull()
    expect(sniffMime(Buffer.from('<html>'), 'image/jpeg')).toBeNull()
  })
  it('accepts ZIP only with an Office declared type', () => {
    const zip = Buffer.from([0x50, 0x4B, 0x03, 0x04, 0, 0])
    expect(sniffMime(zip, 'application/zip')).toBeNull()
    expect(sniffMime(zip, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toMatch(/wordprocessingml/)
  })
})

describe('parseWhatsAppPayload', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: '111' },
      contacts: [{ wa_id: '6281234567890', profile: { name: 'Sari' } }],
      messages: [
        { id: 'wamid.A', from: '6281234567890', timestamp: '1765870000', type: 'text', text: { body: 'Halo' } },
        { id: 'wamid.B', from: '6281234567890', timestamp: '1765870001', type: 'image', image: { id: 'm1', mime_type: 'image/jpeg', caption: 'foto' } },
        { from: '62', timestamp: 'x', type: 'text' }
      ],
      statuses: [{ id: 'wamid.C', status: 'delivered', timestamp: '1765870002', recipient_id: '62' }]
    } }] }]
  }
  it('flattens messages and statuses, skipping malformed items', () => {
    const items = parseWhatsAppPayload(payload)
    expect(items.filter(i => i.kind === 'message')).toHaveLength(2)
    const text = items.find(i => i.kind === 'message' && i.wamid === 'wamid.A')
    expect(text).toMatchObject({ text: 'Halo', profileName: 'Sari', phoneNumberId: '111' })
    const img = items.find(i => i.kind === 'message' && i.wamid === 'wamid.B')
    expect(img).toMatchObject({ text: 'foto', media: { id: 'm1', mime: 'image/jpeg' } })
    expect(items.find(i => i.kind === 'status')).toMatchObject({ status: 'delivered', wamid: 'wamid.C' })
  })
  it('ignores other objects and garbage', () => {
    expect(parseWhatsAppPayload({ object: 'page' })).toEqual([])
    expect(parseWhatsAppPayload(null)).toEqual([])
    expect(parseWhatsAppPayload('x')).toEqual([])
  })
})

describe('Meta webhook signature', () => {
  it('accepts only the exact HMAC', async () => {
    vi.stubGlobal('safeEqual', safeEqual)
    const { validMetaSignature } = await import('../../server/utils/webhook')
    const raw = Buffer.from('{"a":1}')
    const good = 'sha256=' + createHmac('sha256', 'secret').update(raw).digest('hex')
    expect(validMetaSignature(raw, good, 'secret')).toBe(true)
    expect(validMetaSignature(raw, good, 'other')).toBe(false)
    expect(validMetaSignature(Buffer.from('{"a":2}'), good, 'secret')).toBe(false)
    expect(validMetaSignature(raw, undefined, 'secret')).toBe(false)
    expect(validMetaSignature(raw, 'sha1=abc', 'secret')).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe('intoSendWindow (08:00–20:00 WIB)', () => {
  it('keeps times inside the window', () => {
    const t = new Date('2026-12-16T03:00:00Z') // 10:00 WIB
    expect(intoSendWindow(t)).toEqual(t)
  })
  it('moves late evening to 08:00 next day', () => {
    expect(intoSendWindow(new Date('2026-12-16T14:30:00Z')).toISOString()).toBe('2026-12-17T01:00:00.000Z') // 21:30 → 08:00 WIB
  })
  it('moves early morning to 08:00 same day', () => {
    expect(intoSendWindow(new Date('2026-12-15T20:00:00Z')).toISOString()).toBe('2026-12-16T01:00:00.000Z') // 03:00 WIB
  })
})
