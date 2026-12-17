import { describe, expect, it } from 'vitest'
import { chatSessionSchema } from '../../shared/schemas/webchat'
import { publicLeadSchema } from '../../shared/schemas/crm'
import { LEGAL_VERSION } from '../../shared/utils/legal'

describe('consent (UU PDP)', () => {
  const key = 'k'.repeat(24)
  it('webchat needs explicit consent', () => {
    expect(chatSessionSchema.safeParse({ key, name: 'Budi' }).success).toBe(false)
    expect(chatSessionSchema.safeParse({ key, name: 'Budi', consent: false }).success).toBe(false)
    expect(chatSessionSchema.safeParse({ key, name: 'Budi', consent: true }).success).toBe(true)
  })
  it('lead form needs explicit consent', () => {
    expect(publicLeadSchema.safeParse({ name: 'Budi', phone: '081234567890' }).success).toBe(false)
    expect(publicLeadSchema.safeParse({ name: 'Budi', phone: '081234567890', consent: true }).success).toBe(true)
  })
  it('policy version is a date, with an optional same-day revision', () => expect(LEGAL_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}(\.\d+)?$/))
})
