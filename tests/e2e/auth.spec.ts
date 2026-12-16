import { expect, test } from '@playwright/test'
import { AGENT, HAS_DB, OWNER, PASSWORD, freshWindow, loginApi, loginOwnerUi, loginUi, totp } from './helpers'

// Needs Postgres + Valkey with `pnpm db:migrate && pnpm db:seed` (set E2E_DB=1).
test.skip(!HAS_DB, 'E2E_DB=1 not set')
test.describe.configure({ mode: 'serial' })

test('agent logs in without 2FA and lands on the dashboard', async ({ request, baseURL }) => {
  const res = await loginApi(request, AGENT, baseURL!)
  expect(res.ok()).toBe(true)
  expect((await res.json()).next).toBe('app')
})

// Runs after a successful login so repeated local runs never hit the 5-strike lockout.
test('wrong password shows a generic error', async ({ page }) => {
  await loginUi(page, AGENT, 'Salah-Banget-123')
  await expect(page.getByText('Email atau password salah')).toBeVisible()
  await expect(page).toHaveURL(/\/login/)
})

test('unknown email gets the same generic error', async ({ request, baseURL }) => {
  const res = await request.post('/api/auth/login', { data: { email: 'nobody@hema.test', password: PASSWORD }, headers: { origin: baseURL! } })
  expect(res.status()).toBe(401)
  expect((await res.json()).message).toContain('Email atau password salah')
})

test('cross-origin state-changing requests are rejected (CSRF)', async ({ request }) => {
  const res = await request.post('/api/auth/login', { data: { email: AGENT, password: PASSWORD }, headers: { origin: 'https://evil.example' } })
  expect(res.status()).toBe(403)
})

test('owner must pass 2FA, then can invite; agent accepts and has no team access', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000)
  // Password alone only gives a pending-2FA state, not access.
  await loginUi(page, OWNER)
  await page.waitForURL('**/two-factor**')
  const early = await page.request.get('/api/team')
  expect(early.status()).toBe(401)

  await loginOwnerUi(page)
  await expect(page.getByRole('heading', { name: /Selamat (pagi|siang|sore|malam), Pemilik Demo/ })).toBeVisible()

  await page.goto('/settings/team')
  await expect(page.getByText('Anggota tim')).toBeVisible()
  await page.getByRole('button', { name: 'Undang anggota' }).click()
  const email = `agent-${Date.now()}@hema.test`
  await page.getByPlaceholder('nama@bisnis.com').fill(email)
  await page.getByRole('button', { name: 'Buat undangan' }).click()
  const linkInput = page.getByLabel('Tautan undangan')
  await expect(linkInput).toBeVisible()
  const link = await linkInput.inputValue()
  expect(link).toContain('/accept-invite?token=')

  // New user accepts in a separate browser context.
  const ctx = await browser.newContext({ baseURL })
  const p2 = await ctx.newPage()
  await p2.goto(new URL(link).pathname + new URL(link).search)
  await p2.getByLabel('Nama lengkap').fill('Agen Uji')
  await p2.getByLabel('Password', { exact: true }).fill('Kopi-Susu-Gula-Aren-9')
  await p2.getByLabel('Ulangi password').fill('Kopi-Susu-Gula-Aren-9')
  await p2.getByRole('button', { name: /Buat akun/ }).click()
  await p2.waitForURL(url => url.pathname === '/')
  await expect(p2.getByRole('heading', { name: /Agen Uji/ })).toBeVisible()

  // Agents cannot see or call team management.
  const api = await p2.request.get('/api/team')
  expect(api.status()).toBe(403)
  await p2.goto('/settings/team')
  await expect(p2.getByRole('heading', { name: 'Kamu tidak punya akses' })).toBeVisible()
  await expect(p2.getByText('Anggota tim')).toHaveCount(0)

  // The invite token cannot be reused.
  const reuse = await ctx.request.post('/api/auth/accept-invite', {
    data: { token: new URL(link).searchParams.get('token'), name: 'Lagi', password: 'Kopi-Susu-Gula-Aren-9' },
    headers: { origin: baseURL! }
  })
  expect(reuse.status()).toBeGreaterThanOrEqual(400)
  await ctx.close()

  // Owner sees the new member and can log out.
  await page.reload()
  await expect(page.getByText(email)).toBeVisible()
  await page.getByRole('button', { name: 'Menu akun' }).click()
  await page.getByRole('menuitem', { name: 'Keluar' }).click()
  await page.waitForURL('**/login')
  expect((await page.request.get('/api/team')).status()).toBe(401)
})

// Spoofed CF-Connecting-IP keeps these bursts under the per-IP limiter; the app trusts that
// header because production traffic only arrives through the Cloudflare Tunnel.
const ip = (n: number) => ({ 'cf-connecting-ip': `198.51.100.${n}` })

test('one TOTP code cannot be replayed by concurrent requests', async ({ playwright, baseURL }) => {
  test.setTimeout(60_000)
  const clients = await Promise.all([1, 2, 3, 4].map(n => playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...ip(10 + n) } })))
  for (const c of clients) {
    const r = await c.post('/api/auth/login', { data: { email: OWNER, password: PASSWORD } })
    expect((await r.json()).next).toBe('2fa')
  }
  await freshWindow()
  const code = totp()
  const results = await Promise.all(clients.map(c => c.post('/api/auth/2fa/verify', { data: { code } })))
  expect(results.filter(r => r.ok()).length).toBe(1)
  await Promise.all(clients.map(c => c.dispose()))
})

test('concurrent wrong passwords still trigger the lockout', async ({ playwright, baseURL }) => {
  const email = 'lockout@hema.test'
  const c = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } })
  await Promise.all([1, 2, 3, 4, 5, 6, 7].map(n =>
    c.post('/api/auth/login', { data: { email, password: 'Salah-Banget-123' }, headers: ip(30 + n) })))
  const right = await c.post('/api/auth/login', { data: { email, password: PASSWORD }, headers: ip(40) })
  expect(right.status()).toBe(401)
  await c.dispose()
})
