import { generateSync } from 'otplib'
import type { APIRequestContext, Page } from '@playwright/test'

// Seeded by scripts/seed-dev.ts (dev/e2e only).
export const DEV_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
export const PASSWORD = process.env.SEED_PASSWORD ?? 'Demo-Hema-2026!'
export const OWNER = 'owner@hema.test'
export const AGENT = 'cs@hema.test'
/** Second seeded agent: spreads logins across the per-email rate limit. */
export const AGENT2 = 'cs2@hema.test'
export const HAS_DB = process.env.E2E_DB === '1'

export function totp() {
  return generateSync({ secret: DEV_TOTP_SECRET })
}

/** Wait for a fresh 30 s TOTP window so the server's replay protection never rejects us. */
export async function freshWindow() {
  const msIntoStep = Date.now() % 30_000
  if (msIntoStep > 0) await new Promise(r => setTimeout(r, 30_000 - msIntoStep + 200))
}

export async function loginUi(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Masuk' }).click()
}

export async function loginOwnerUi(page: Page) {
  await loginUi(page, OWNER)
  await page.waitForURL('**/two-factor**')
  await freshWindow()
  await page.getByRole('textbox', { name: 'pin input 1 of 6' }).click()
  await page.keyboard.type(totp())
  await page.waitForURL(url => !url.pathname.startsWith('/two-factor'))
}

export async function loginApi(request: APIRequestContext, email: string, origin: string) {
  return request.post('/api/auth/login', { data: { email, password: PASSWORD }, headers: { origin } })
}
