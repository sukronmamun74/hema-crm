import { expect, test } from '@playwright/test'

test('health endpoint answers and exposes no internals', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.ok()).toBe(true)
  const body = await res.json()
  expect(body.checks.app).toBe('ok')
  expect(JSON.stringify(body)).not.toMatch(/postgres|redis:\/\/|password/i)
})

test('security headers are present', async ({ request }) => {
  const res = await request.get('/')
  const h = res.headers()
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['x-frame-options']).toBe('DENY')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['x-request-id']).toBeTruthy()
})

test('dashboard shell renders', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('HEMA CRM — Fase 0')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible()
})
