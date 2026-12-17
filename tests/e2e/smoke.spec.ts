import { expect, test } from '@playwright/test'

test('health endpoint answers and exposes no internals', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.ok()).toBe(true)
  const body = await res.json()
  expect(body.checks.app).toBe('ok')
  expect(JSON.stringify(body)).not.toMatch(/postgres|redis:\/\/|password/i)
})

test('security headers and nonce CSP are present on pages', async ({ request }) => {
  const res = await request.get('/login')
  const h = res.headers()
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['x-frame-options']).toBe('DENY')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['x-request-id']).toBeTruthy()
  const csp = h['content-security-policy'] ?? ''
  const nonce = csp.match(/'nonce-([^']+)'/)?.[1]
  expect(nonce).toBeTruthy()
  expect(csp).toContain('frame-ancestors \'none\'')
  expect(csp).not.toContain('\'unsafe-eval\'')
  const html = await res.text()
  for (const tag of html.match(/<script\b[^>]*>/g) ?? []) expect(tag).toContain(`nonce="${nonce}"`)
})

test('API responses carry a strict CSP', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.headers()['content-security-policy']).toContain('default-src \'none\'')
})

test('anonymous visitors are sent to the login page', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { name: 'Masuk' })).toBeVisible()
})

test('privacy policy and terms are public', async ({ page }) => {
  for (const [path, heading] of [['/privacy', 'Kebijakan Privasi'], ['/terms', 'Syarat Layanan']] as const) {
    const res = await page.goto(path)
    expect(res?.status()).toBe(200)
    expect(page.url()).toContain(path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  }
})
