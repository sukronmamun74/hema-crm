import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

const lookupMock = vi.fn()
vi.mock('node:dns/promises', () => ({ lookup: (...a: unknown[]) => lookupMock(...a) }))

const { isPublicAddress, postWebhook, signBody, validateWebhookUrl } = await import('../../server/services/webhooks')

describe('webhook URL validation (SEC-OWH-2)', () => {
  it('accepts a normal https URL', () => {
    expect(validateWebhookUrl('https://hooks.example.com/hema?x=1')).toEqual({ ok: true, url: 'https://hooks.example.com/hema?x=1' })
    expect(validateWebhookUrl('https://hooks.example.com:443/a').ok).toBe(true)
  })
  it.each([
    ['http://hooks.example.com/a', 'not_https'],
    ['https://hooks.example.com:8443/a', 'port'],
    ['https://user:pw@hooks.example.com/a', 'credentials'],
    ['https://127.0.0.1/a', 'ip_literal'],
    ['https://[::1]/a', 'ip_literal'],
    ['https://2130706433/a', 'ip_literal'],
    ['https://0x7f.1/a', 'ip_literal'],
    ['https://localhost/a', 'private_host'],
    ['https://postgres/a', 'private_host'],
    ['https://db.internal/a', 'private_host'],
    ['https://printer.local/a', 'private_host'],
    ['https://crm.hema.id/api', 'own_domain'],
    ['https://x.crm.hema.id/api', 'own_domain'],
    ['not a url', 'invalid'],
    [`https://a.example.com/${'x'.repeat(600)}`, 'too_long']
  ])('rejects %s', (url, reason) => {
    expect(validateWebhookUrl(url, ['crm.hema.id'])).toEqual({ ok: false, reason })
  })
})

describe('address filter (SEC-OWH-3)', () => {
  it.each(['10.1.2.3', '172.16.0.1', '192.168.1.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:a00:1', '::FFFF:A9FE:A9FE', '224.0.0.1'])('%s is not public', (ip) => {
    expect(isPublicAddress(ip)).toBe(false)
  })
  it.each(['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111', '::ffff:8.8.8.8'])('%s is public', (ip) => {
    expect(isPublicAddress(ip)).toBe(true)
  })
})

describe('delivery', () => {
  it('refuses a domain that resolves to an internal address (DNS rebinding)', async () => {
    lookupMock.mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }])
    expect(await postWebhook('https://evil.example.com/a', {}, '{}')).toEqual({ ok: false, error: 'blocked_address' })
  })
  it('refuses when any resolved address is internal', async () => {
    lookupMock.mockResolvedValueOnce([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.5', family: 4 }])
    expect(await postWebhook('https://mixed.example.com/a', {}, '{}')).toEqual({ ok: false, error: 'blocked_address' })
  })
  it('reports DNS failure as a category', async () => {
    lookupMock.mockRejectedValueOnce(new Error('ENOTFOUND'))
    expect(await postWebhook('https://nope.example.com/a', {}, '{}')).toEqual({ ok: false, error: 'dns' })
  })
  it('never resolves a URL that fails the static check', async () => {
    lookupMock.mockClear()
    expect(await postWebhook('https://localhost/a', {}, '{}')).toEqual({ ok: false, error: 'blocked_url' })
    expect(lookupMock).not.toHaveBeenCalled()
  })
})

describe('signature (SEC-OWH-5)', () => {
  it('is HMAC-SHA256 over "timestamp.body"', () => {
    const want = createHmac('sha256', 's3cret').update('1700000000.{"a":1}').digest('hex')
    expect(signBody('s3cret', '1700000000', '{"a":1}')).toBe(`v1=${want}`)
  })
})
