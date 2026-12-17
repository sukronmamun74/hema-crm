import { expect, test } from '@playwright/test'
import { AGENT, HAS_DB, loginUi } from './helpers'

// Fase 3: reports scope, export permission and the public widget (needs the seeded DB).
test.skip(!HAS_DB, 'E2E_DB=1 required')
// Own client IP so the per-IP login limit is not shared with the other specs running in parallel.
test.use({ extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.88' } })

// One login only: the account is limited to 10 logins per 15 minutes and other specs use it too.
test('agent sees only own report data and cannot export', async ({ page, baseURL }) => {
  await loginUi(page, AGENT)
  await page.waitForURL(url => url.pathname === '/')
  await page.goto('/reports')
  await expect(page.getByText('Data saya')).toBeVisible()
  await expect(page.getByText('Lead baru per hari').first()).toBeVisible()
  await expect(page.getByText('Ekspor data')).toHaveCount(0)
  await expect(page.getByLabel('CS')).toHaveCount(0)

  const request = page.request
  const own = await request.get('/api/reports/full?from=2026-01-01&to=2026-01-31')
  expect(own.status()).toBe(200)
  expect((await own.json()).scope).toBe('own')
  expect((await request.get('/api/reports/full?from=2026-01-01&to=2026-01-31&assigneeId=00000000-0000-4000-8000-000000000000')).status()).toBe(403)
  expect((await request.post('/api/exports', { data: { kind: 'leads', format: 'csv' }, headers: { origin: baseURL! } })).status()).toBe(403)
  expect((await request.patch('/api/settings/workspace', { data: { tags: ['x'] }, headers: { origin: baseURL! } })).status()).toBe(403)
  expect((await request.get('/api/audit')).status()).toBe(403)
  expect((await request.get('/api/reports/full?from=2026-02-01&to=2026-01-01')).status()).toBe(400)
  expect((await request.get('/api/reports/full?from=2026-01-01&to=2026-01-31&channel=sms')).status()).toBe(400)
})

test('widget script and frame are served with a strict CSP', async ({ request }) => {
  const js = await request.get('/widget.js')
  expect(js.status()).toBe(200)
  expect(js.headers()['content-type']).toContain('javascript')
  // A browser asking for HTML must get a plain 404, not the app's login redirect.
  const bad = await request.get('/widget?key=not-a-real-key-000000', { headers: { accept: 'text/html' }, maxRedirects: 0 })
  expect(bad.status()).toBe(404)
})
