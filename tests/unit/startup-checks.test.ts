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

describe('deploy config checks', () => {
  const legal = { company: 'a', address: 'b', email: 'c', whatsapp: 'd' }
  const base = { production: true, legal, turnstileSiteKey: 'a', turnstileSecretKey: 'b' }
  const r2 = { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' }
  it('passes a complete production config', () => {
    expect(configWarnings({ ...base, siteUrl: 'https://crm.hema.id', r2, aiApiKey: 'k', vapidPublicKey: 'v' })).toEqual([])
  })
  it('flags http site URL, missing or half R2, empty AI and VAPID keys', () => {
    const w = configWarnings({ ...base, siteUrl: 'http://crm.hema.id', r2: { ...r2, bucket: '' }, aiApiKey: '', vapidPublicKey: '' })
    expect(w.join('\n')).toMatch(/NUXT_SITE_URL/)
    expect(w.join('\n')).toMatch(/half configured/)
    expect(w.join('\n')).toMatch(/AI_API_KEY/)
    expect(w.join('\n')).toMatch(/VAPID/)
    expect(configWarnings({ ...base, r2: { accountId: '', accessKeyId: '', secretAccessKey: '', bucket: '' } }).join()).toMatch(/not configured/)
  })
  it('stays quiet about R2 and keys in development', () => {
    expect(configWarnings({ ...base, production: false, r2: { accountId: '', accessKeyId: '', secretAccessKey: '', bucket: '' }, aiApiKey: '', vapidPublicKey: '', siteUrl: 'http://localhost:3000' })).toEqual([])
  })
})
