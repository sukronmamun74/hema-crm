import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isAllowedPushEndpoint, validPushKeys } from '../../server/services/push'

describe('push endpoint allowlist (SEC-PUSH-2)', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QF1',
    'https://wns2-par02p.notify.windows.com/w/?token=abc'
  ])('allows %s', u => expect(isAllowedPushEndpoint(u)).toBe(true))
  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'https://evil.com/fcm.googleapis.com',
    'https://fcm.googleapis.com.evil.com/x',
    'https://169.254.169.254/latest',
    'https://localhost/x',
    'not a url'
  ])('refuses %s', u => expect(isAllowedPushEndpoint(u)).toBe(false))
})

describe('push keys', () => {
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url')
  const auth = Buffer.alloc(16, 2).toString('base64url')
  it('accepts a P-256 key and 16-byte auth', () => expect(validPushKeys(p256dh, auth)).toBe(true))
  it('refuses wrong sizes or encodings', () => {
    expect(validPushKeys(Buffer.alloc(65, 1).toString('base64url'), auth)).toBe(false)
    expect(validPushKeys(p256dh, Buffer.alloc(8).toString('base64url'))).toBe(false)
    expect(validPushKeys('a b', auth)).toBe(false)
  })
})

describe('service worker (SEC-PUSH-7)', () => {
  const sw = readFileSync('public/sw.js', 'utf8')
  it('has no fetch handler and caches nothing', () => {
    expect(sw).not.toMatch(/addEventListener\(['"]fetch/)
    expect(sw).not.toMatch(/caches\./)
  })
  it('opens only same-origin relative paths', () => {
    const safePath = new Function(`${/function safePath[\s\S]*?\n\}/.exec(sw)![0]}; return safePath`)() as (u: unknown) => string
    expect(safePath('/inbox/123')).toBe('/inbox/123')
    expect(safePath('//evil.com/x')).toBe('/')
    expect(safePath('https://evil.com')).toBe('/')
    expect(safePath('javascript:alert(1)')).toBe('/')
    expect(safePath('/x?redirect=https://evil.com')).toBe('/')
  })
})
