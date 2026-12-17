import { expect, test } from '@playwright/test'
import { AGENT, HAS_DB, loginApi } from './helpers'

test.skip(!HAS_DB, 'E2E_DB=1 required')

test('agent cannot change booking settings or reach unknown bookings', async ({ request, baseURL }) => {
  expect((await loginApi(request, AGENT, baseURL!)).ok()).toBe(true)
  const headers = { origin: baseURL! }
  const settings = await request.patch('/api/settings/workspace', { headers, data: { booking: { enabled: true, slotMinutes: 60, capacity: 1, horizonDays: 30, leadTimeHours: 2, aiEnabled: true, aiStatus: 'confirmed', aiDailyCap: 200 } } })
  expect(settings.status()).toBe(403)
  const random = '01a27d9e-0000-7000-8000-000000000000'
  expect((await request.patch(`/api/bookings/${random}`, { headers, data: { status: 'cancelled' } })).status()).toBe(404)
  // A contact outside the agent's scope looks like it does not exist.
  const create = await request.post('/api/bookings', { headers: { ...headers, 'idempotency-key': 'e2e-agent-key-0001' }, data: { contactId: random, date: '2030-01-01', time: '09:00' } })
  expect(create.status()).toBe(404)
  // Missing idempotency key is refused before anything else.
  expect((await request.post('/api/bookings', { headers, data: { contactId: random, date: '2030-01-01', time: '09:00' } })).status()).toBe(400)
  // Ranges are bounded.
  expect((await request.get('/api/bookings?from=2026-01-01&to=2026-12-31')).status()).toBe(422)
  expect((await request.get('/api/bookings?from=2026-12-01&to=2026-12-07')).status()).toBe(200)
})
