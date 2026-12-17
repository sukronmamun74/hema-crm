import { describe, expect, it } from 'vitest'
import { configWarnings } from '../../server/utils/startup-checks'

const legal = { company: 'PT Contoh', address: 'Jl. Contoh 1', email: 'halo@contoh.id', whatsapp: '0812' }

describe('startup configuration warnings', () => {
  it('quiet when everything is set', () => {
    expect(configWarnings({ production: true, legal, turnstileSiteKey: 'a', turnstileSecretKey: 'b' })).toEqual([])
  })
  it('names missing legal fields', () => {
    const w = configWarnings({ production: false, legal: { ...legal, address: '', email: ' ' }, turnstileSiteKey: '', turnstileSecretKey: '' })
    expect(w[0]).toContain('NUXT_PUBLIC_LEGAL_ADDRESS')
    expect(w[0]).toContain('NUXT_PUBLIC_LEGAL_EMAIL')
  })
  it('flags unpaired Turnstile keys', () => {
    expect(configWarnings({ production: false, legal, turnstileSiteKey: 'a', turnstileSecretKey: '' }).join()).toContain('pair')
  })
  it('flags missing Turnstile only in production', () => {
    expect(configWarnings({ production: false, legal, turnstileSiteKey: '', turnstileSecretKey: '' })).toEqual([])
    expect(configWarnings({ production: true, legal, turnstileSiteKey: '', turnstileSecretKey: '' })).toHaveLength(1)
  })
})
