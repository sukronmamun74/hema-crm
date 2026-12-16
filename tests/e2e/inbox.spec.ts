import { createHmac, randomInt } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import postgres from 'postgres'
import { AGENT, HAS_DB, loginApi } from './helpers'

// Each test gets a fresh request context, so each one logs in as the agent.
// Needs Postgres + Valkey + a running worker (`pnpm worker:dev`), the seeded WhatsApp channel
// (phone_number_id 100000000000001) and NUXT_META_APP_SECRET / NUXT_DATABASE_OWNER_URL in the env.
const SECRET = process.env.NUXT_META_APP_SECRET
const OWNER_DB = process.env.NUXT_DATABASE_OWNER_URL
test.skip(!HAS_DB || !SECRET || !OWNER_DB, 'E2E_DB=1, NUXT_META_APP_SECRET and NUXT_DATABASE_OWNER_URL required')
test.describe.configure({ mode: 'serial' })

const PHONE_ID = '100000000000001'
const from = `62813${randomInt(10_000_000, 99_999_999)}`
const wamid = `wamid.e2e.${Date.now()}`
const text = `Halo dari e2e ${Date.now()}`

function payload() {
  return JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: PHONE_ID },
      contacts: [{ wa_id: from, profile: { name: 'E2E Pelanggan' } }],
      messages: [{ id: wamid, from, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }]
    } }] }]
  })
}
const sign = (raw: string, secret = SECRET!) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')

async function findConversation(request: APIRequestContext) {
  for (let i = 0; i < 40; i++) {
    const res = await request.get('/api/conversations', { params: { q: from.slice(-8) } })
    const { items } = await res.json() as { items: { id: string }[] }
    if (items[0]) return items[0].id
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error('conversation never appeared — is the worker running?')
}

let conversationId = ''

test('webhook with a bad signature is rejected', async ({ request }) => {
  const raw = payload()
  const res = await request.post('/api/webhooks/whatsapp', { data: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(raw, 'wrong-secret') } })
  expect(res.status()).toBe(401)
  const unsigned = await request.post('/api/webhooks/whatsapp', { data: raw, headers: { 'content-type': 'application/json' } })
  expect(unsigned.status()).toBe(401)
})

test('the same wamid delivered twice creates one message', async ({ request, baseURL }) => {
  const raw = payload()
  for (let i = 0; i < 2; i++) {
    const res = await request.post('/api/webhooks/whatsapp', { data: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(raw) } })
    expect(res.status()).toBe(200)
  }
  expect((await loginApi(request, AGENT, baseURL!)).ok()).toBe(true)
  conversationId = await findConversation(request)
  await new Promise(r => setTimeout(r, 1500))
  const res = await request.get(`/api/conversations/${conversationId}/messages`)
  const { items } = await res.json() as { items: { body: string | null }[] }
  expect(items.filter(m => m.body === text)).toHaveLength(1)
})

test('internal notes are stored but never queued for sending', async ({ request, baseURL }) => {
  expect((await loginApi(request, AGENT, baseURL!)).ok()).toBe(true)
  const res = await request.post(`/api/conversations/${conversationId}/messages`, { data: { kind: 'note', body: 'catatan rahasia' }, headers: { origin: baseURL! } })
  expect(res.ok()).toBe(true)
  const sql = postgres(OWNER_DB!, { max: 1 })
  try {
    const rows = await sql`select is_internal_note, provider_message_id from messages where conversation_id = ${conversationId} and body = 'catatan rahasia'`
    expect(rows).toHaveLength(1)
    expect(rows[0]!.is_internal_note).toBe(true)
    expect(rows[0]!.provider_message_id).toBeNull()
  } finally {
    await sql.end()
  }
})

test('free text is refused once the 24 h window has closed', async ({ request, baseURL }) => {
  const sql = postgres(OWNER_DB!, { max: 1 })
  try {
    await sql`update conversations set last_inbound_at = now() - interval '25 hours' where id = ${conversationId}`
  } finally {
    await sql.end()
  }
  expect((await loginApi(request, AGENT, baseURL!)).ok()).toBe(true)
  const res = await request.post(`/api/conversations/${conversationId}/messages`, { data: { kind: 'text', body: 'halo' }, headers: { origin: baseURL! } })
  expect(res.status()).toBe(422)
})

test('agent cannot reach records outside their scope', async ({ request, baseURL }) => {
  expect((await loginApi(request, AGENT, baseURL!)).ok()).toBe(true)
  const random = '01a27d9e-0000-7000-8000-000000000000'
  expect((await request.get(`/api/leads/${random}`)).status()).toBe(404)
  expect((await request.get('/api/kb')).status()).toBe(403)
  const bulk = await request.post('/api/leads/bulk', { data: { ids: [random], action: 'tag', tag: 'x' }, headers: { origin: baseURL! } })
  expect(bulk.status()).toBe(403)
  const kb = await request.post('/api/kb', { data: { title: 'xxx', body: 'yyyyyyyyyyyy' }, headers: { origin: baseURL! } })
  expect(kb.status()).toBe(403)
})
