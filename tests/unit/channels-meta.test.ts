import { beforeAll, describe, expect, it, vi } from 'vitest'
import { parseMetaPayload } from '../../server/services/meta/payload'
import { adsFromReferral } from '../../server/services/leads'
import { canSendFreeText, supportsTemplates } from '../../server/services/window'
import { safeEqual } from '../../server/utils/crypto'

const PAGE = '200000000000001'
const msg = (over: Record<string, unknown> = {}) => ({
  sender: { id: '7000000000000001' },
  recipient: { id: PAGE },
  timestamp: 1_800_000_000_000,
  message: { mid: 'm_1', text: 'Halo' },
  ...over
})

describe('parseMetaPayload', () => {
  it('parses a Messenger text message with an ad referral', () => {
    const items = parseMetaPayload({ object: 'page', entry: [{ id: PAGE, messaging: [msg({ referral: { source: 'ADS', ad_id: '123' } })] }] })
    expect(items).toHaveLength(1)
    const it0 = items[0]!
    expect(it0.channelType).toBe('messenger')
    expect(it0.kind).toBe('message')
    if (it0.kind !== 'message') return
    expect(it0.identity).toEqual({ kind: 'psid', value: '7000000000000001' })
    expect(it0.text).toBe('Halo')
    expect(it0.referral).toMatchObject({ ad_id: '123' })
  })

  it('maps instagram objects to the ig identity', () => {
    const items = parseMetaPayload({ object: 'instagram', entry: [{ id: PAGE, messaging: [msg()] }] })
    expect(items[0]?.channelType).toBe('instagram')
    expect(items[0]?.kind === 'message' && items[0].identity?.kind).toBe('ig')
  })

  it('skips echoes, deleted messages, bad ids and a recipient that is not the entry', () => {
    const items = parseMetaPayload({
      object: 'page',
      entry: [{
        id: PAGE,
        messaging: [
          msg({ message: { mid: 'e', text: 'x', is_echo: true } }),
          msg({ message: { mid: 'd', is_deleted: true } }),
          msg({ sender: { id: '../../me' } }),
          msg({ recipient: { id: '999' } })
        ]
      }]
    })
    expect(items).toHaveLength(0)
  })

  it('turns attachments into a placeholder text and a media url', () => {
    const items = parseMetaPayload({ object: 'page', entry: [{ id: PAGE, messaging: [msg({ message: { mid: 'a', attachments: [{ type: 'image', payload: { url: 'https://scontent.xx.fbcdn.net/a.jpg' } }] } })] }] })
    const it0 = items[0]!
    expect(it0.kind === 'message' && it0.mediaUrl?.url).toContain('fbcdn.net')
    expect(it0.kind === 'message' && it0.text).toMatch(/gambar/)
  })

  it('parses a leadgen change', () => {
    const items = parseMetaPayload({ object: 'page', entry: [{ id: PAGE, changes: [{ field: 'leadgen', value: { leadgen_id: '444', form_id: '55', ad_id: '66', page_id: PAGE, created_time: 1_800_000_000 } }] }] })
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'leadgen', channelType: 'lead_ads', leadgenId: '444', externalId: 'leadgen:444' })
  })

  it('ignores junk', () => {
    expect(parseMetaPayload(null)).toEqual([])
    expect(parseMetaPayload({ object: 'user', entry: [] })).toEqual([])
    expect(parseMetaPayload({ object: 'page', entry: 'x' })).toEqual([])
  })
})

describe('adsFromReferral', () => {
  it('reads CTWA and Messenger referrals', () => {
    expect(adsFromReferral({ source_type: 'ad', source_id: '9', headline: 'Promo' })).toEqual({ adId: '9', adName: 'Promo' })
    expect(adsFromReferral({ ad_id: '7' })).toEqual({ adId: '7' })
    expect(adsFromReferral({ source_type: 'post', source_id: '1' })).toBeNull()
    expect(adsFromReferral(null)).toBeNull()
  })
})

describe('channel rules', () => {
  it('only WhatsApp has the 24h template rule', () => {
    expect(supportsTemplates('whatsapp')).toBe(true)
    expect(supportsTemplates('messenger')).toBe(false)
    expect(canSendFreeText('webchat', null)).toBe(true)
    expect(canSendFreeText('whatsapp', null)).toBe(false)
    expect(canSendFreeText('instagram', new Date())).toBe(true)
  })
})

describe('webchat tokens', () => {
  let wc: typeof import('../../server/utils/webchat')
  beforeAll(async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ encryptionKey: 'k'.repeat(64) }))
    vi.stubGlobal('safeEqual', safeEqual)
    wc = await import('../../server/utils/webchat')
  })
  const CH = '01a28137-62bf-73fc-b585-844b23a9479c'

  it('round-trips and rejects tampering', () => {
    const { token, visitorId } = wc.issueVisitorToken(CH)
    expect(wc.verifyVisitorToken(token)).toEqual({ visitorId, channelId: CH })
    expect(wc.verifyVisitorToken(token.slice(0, -2) + 'xx')).toBeNull()
    const [v, , iat, s] = token.split('.')
    expect(wc.verifyVisitorToken(`${v}.${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}.${iat}.${s}`)).toBeNull()
    // Old 3-part tokens (no issued-at) are no longer accepted.
    expect(wc.verifyVisitorToken(`${v}.${CH}.${s}`)).toBeNull()
    expect(wc.verifyVisitorToken(undefined)).toBeNull()
    expect(wc.verifyVisitorToken('a'.repeat(300))).toBeNull()
  })

  it('expires visitor tokens after 30 days', () => {
    const t0 = Date.parse('2026-01-01T00:00:00Z')
    const { token } = wc.issueVisitorToken(CH, t0)
    expect(wc.verifyVisitorToken(token, t0 + 29 * 86_400_000)).not.toBeNull()
    expect(wc.verifyVisitorToken(token, t0 + 31 * 86_400_000)).toBeNull()
    expect(wc.verifyVisitorToken(token, t0 - 3_600_000)).toBeNull()
  })

  it('builds frame-ancestors from https origins only', () => {
    expect(wc.frameAncestors(['https://bekam.id', 'http://evil.test', 'https://x.id/path', 'https://a.id; script-src *'])).toBe('https://bekam.id')
    expect(wc.frameAncestors([])).toBe('\'none\'')
    expect(wc.frameAncestors(undefined)).toBe('\'none\'')
  })
})
