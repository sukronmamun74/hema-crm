import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import postgres from 'postgres'
import { AGENT, HAS_DB, OWNER, PASSWORD, freshWindow, loginApi, totp } from './helpers'

// Fase 3 litar H-1/H-2 + L-5: tables without RLS (channels, users) must still be scoped to the
// caller's workspace, and the new sensitive endpoints refuse lower roles.
// A second workspace is created directly in the DB and removed afterwards.
const OWNER_DB = process.env.NUXT_DATABASE_OWNER_URL
test.skip(!HAS_DB || !OWNER_DB, 'E2E_DB=1 and NUXT_DATABASE_OWNER_URL required')
test.describe.configure({ mode: 'serial' })
test.use({ extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.89' } })

const wsB = randomUUID()
const userB = randomUUID()
const chanB = randomUUID()
const chanName = `Kanal rahasia ${wsB.slice(0, 8)}`
// A dedicated 2FA admin in workspace A (same password and TOTP secret as the seeded owner):
// the owner's own 2FA attempts are limited to 5 per 5 minutes and auth.spec uses them.
const adminA = randomUUID()
const adminEmail = `admin-${adminA.slice(0, 8)}@e2e.test`
let sql: ReturnType<typeof postgres>

test.beforeAll(async () => {
  sql = postgres(OWNER_DB!, { max: 1 })
  await sql`insert into users (id, workspace_id, email, name, role, password_hash, totp_secret_enc, totp_enabled_at)
            select ${adminA}, workspace_id, ${adminEmail}, 'Admin E2E', 'admin', password_hash, totp_secret_enc, now()
            from users where email = ${OWNER}`
  await sql`insert into workspaces (id, name) values (${wsB}, 'Workspace B (e2e)')`
  await sql`insert into users (id, workspace_id, email, name, role, password_hash)
            values (${userB}, ${wsB}, ${`b-${wsB.slice(0, 8)}@e2e.test`}, 'Pengguna Workspace B', 'agent', 'x')`
  // An active, non-simulated WhatsApp channel with a WABA id and a (bogus) token: before the fix,
  // workspace A's template sync tried to use it and leaked its name in `errors`.
  await sql`insert into channels (id, workspace_id, type, name, external_id, config, status, access_token_enc)
            values (${chanB}, ${wsB}, 'whatsapp', ${chanName}, ${`9${Date.now()}`}, ${sql.json({ wabaId: '123456789012345' })}, 'active', 'bogus')`
})

test.afterAll(async () => {
  await sql`delete from channels where workspace_id = ${wsB}`
  await sql`delete from users where workspace_id = ${wsB}`
  await sql`delete from workspaces where id = ${wsB}`
  // Audit rows reference the admin, so it is retired instead of deleted.
  await sql`update users set active = false, deleted_at = now(), totp_secret_enc = null where id = ${adminA}`
  await sql.end()
})

test('agent cannot merge, anonymize or download someone else\'s export', async ({ request, baseURL }) => {
  expect((await loginApi(request, AGENT, baseURL!)).ok()).toBe(true)
  const id = randomUUID()
  const h = { origin: baseURL! }
  expect((await request.post(`/api/contacts/${id}/merge`, { data: { sourceId: randomUUID() }, headers: h })).status()).toBe(403)
  expect((await request.get(`/api/contacts/${id}/duplicates`)).status()).toBe(403)
  expect((await request.post(`/api/contacts/${id}/anonymize`, { data: { confirm: 'HAPUS' }, headers: h })).status()).toBe(403)
  expect((await request.post('/api/templates/sync', { headers: h })).status()).toBe(403)
  expect([403, 410]).toContain((await request.get(`/api/exports/${id}/download`)).status())
})

test('workspace A never sees workspace B users or channels', async ({ playwright, baseURL }) => {
  test.setTimeout(60_000)
  const c = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'origin': baseURL!, 'cf-connecting-ip': '198.51.100.77' } })
  const login = await c.post('/api/auth/login', { data: { email: adminEmail, password: PASSWORD } })
  expect(login.ok(), `login ${login.status()}`).toBe(true)
  await freshWindow()
  const v = await c.post('/api/auth/2fa/verify', { data: { code: totp() } })
  expect(v.ok(), `2fa ${v.status()} ${await v.text()}`).toBe(true)

  const rep = await (await c.get('/api/reports/full?from=2026-01-01&to=2026-12-31')).json() as { members: { id: string }[], agents: { id: string }[] }
  expect(rep.members.length).toBeGreaterThan(0)
  expect(rep.members.map(m => m.id)).not.toContain(userB)
  expect(rep.agents.map(a => a.id)).not.toContain(userB)
  expect((await c.get(`/api/reports/full?from=2026-01-01&to=2026-12-31&assigneeId=${userB}`).then(r => r.json()) as { agents: unknown[] }).agents).toHaveLength(0)

  const sync = await c.post('/api/templates/sync')
  expect(sync.status()).toBe(200)
  const body = await sync.json() as { errors: string[] }
  expect(JSON.stringify(body)).not.toContain(chanName)

  // litar L-7: another export-capable user cannot take the owner's one-time download.
  const [ownerExport] = await sql<{ id: string }[]>`insert into data_exports (id, workspace_id, requested_by, kind, format, status, file_key, row_count, expires_at)
    select ${randomUUID()}, workspace_id, id, 'leads', 'csv', 'ready', ${`exports/e2e-${randomUUID()}.csv`}, 1, now() + interval '1 hour' from users where email = ${OWNER}
    returning id`
  expect((await c.get(`/api/exports/${ownerExport!.id}/download`)).status()).toBe(410)
  const [still] = await sql<{ downloaded_at: Date | null, status: string }[]>`select downloaded_at, status from data_exports where id = ${ownerExport!.id}`
  expect(still).toEqual({ downloaded_at: null, status: 'ready' })
  await sql`delete from data_exports where id = ${ownerExport!.id}`

  // Fase 4A step-up: an export needs a fresh 2FA code; the login code cannot be replayed.
  expect((await c.post('/api/exports', { data: { kind: 'leads', format: 'csv' } })).status()).toBe(400)
  expect((await c.post('/api/exports', { data: { kind: 'leads', format: 'csv', totpCode: totp() } })).status()).toBe(403)
  await c.dispose()
})
