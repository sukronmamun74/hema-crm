import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.E2E_PORT ?? 3100)

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    // Set PW_CHROMIUM_PATH to reuse a preinstalled browser instead of `playwright install`.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /isolation\.spec\.ts/ },
    // Logs in as the owner with TOTP: runs after the others so it never shares a 30 s window
    // with auth.spec (one-time codes are replay-protected).
    { name: 'isolation', use: { ...devices['Desktop Chrome'] }, testMatch: /isolation\.spec\.ts/, dependencies: ['chromium'] }
  ],
  webServer: {
    command: `PORT=${port} node .output/server/index.mjs`,
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000
  }
})
