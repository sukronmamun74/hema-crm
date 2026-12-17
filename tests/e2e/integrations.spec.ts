import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { AGENT2, HAS_DB, PASSWORD } from './helpers'

// Own test IP (TEST-NET-2) so these logins do not count against the suite's shared per-IP limit.
const login = (request: APIRequestContext, baseURL: string, n: number) =>
  request.post('/api/auth/login', { data: { email: AGENT2, password: PASSWORD }, headers: { 'origin': baseURL, 'cf-connecting-ip': `198.51.100.${200 + n}` } })

test.skip(!HAS_DB, 'E2E_DB=1 required')

test('agent cannot manage webhooks or import contacts', async ({ request, baseURL }) => {
  expect((await login(request, baseURL!, 1)).ok()).toBe(true)
  const headers = { origin: baseURL! }
  expect((await request.get('/api/integrations/webhooks')).status()).toBe(403)
  expect((await request.post('/api/integrations/webhooks', { headers, data: { url: 'https://example.com/hook', events: ['lead.created'], code: '000000' } })).status()).toBe(403)
  const random = '01a27d9e-0000-7000-8000-000000000000'
  expect((await request.delete(`/api/integrations/webhooks/${random}`, { headers })).status()).toBe(403)
  expect((await request.post('/api/imports/contacts', { headers: { ...headers, 'content-type': 'text/csv' }, data: 'name,phone\nA,08123456789\n' })).status()).toBe(403)
  expect((await request.post(`/api/imports/contacts/${random}/commit`, { headers, data: { mapping: { name: 'name' }, consent: true } })).status()).toBe(403)
})

test('push subscriptions only accept known push services and valid keys', async ({ request, baseURL }) => {
  expect((await login(request, baseURL!, 2)).ok()).toBe(true)
  const headers = { origin: baseURL! }
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url')
  const auth = Buffer.alloc(16, 2).toString('base64url')
  const bad = await request.post('/api/push/subscription', { headers, data: { endpoint: 'https://169.254.169.254/latest', keys: { p256dh, auth } } })
  expect([400, 422]).toContain(bad.status())
  const badKeys = await request.post('/api/push/subscription', { headers, data: { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', keys: { p256dh: 'abc', auth } } })
  expect([400, 422]).toContain(badKeys.status())
  const ok = await request.post('/api/push/subscription', { headers, data: { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e-test', keys: { p256dh, auth } } })
  expect(ok.ok()).toBe(true)
  expect((await request.delete('/api/push/subscription', { headers, data: { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e-test' } })).ok()).toBe(true)
})
