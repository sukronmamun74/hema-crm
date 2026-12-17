// Load test (roadmap 4.3): inbound WhatsApp burst + concurrent CS sessions, against a LOCAL or
// STAGING server only. Never point it at production: it creates contacts and conversations.
//
//   set -a; . ./.env; set +a
//   node scripts/load-test.mjs --base http://localhost:3300 --rate 300 --seconds 60 --cs 20
//
// Targets (roadmap 4.3): webhook ack p95 < 500 ms with no 5xx; every message stored within 60 s;
// CS API p95 < 800 ms with 20 concurrent agents. Exit code 1 if a target is missed.
import { createHmac } from 'node:crypto'
import postgres from 'postgres'

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : def
}
const base = arg('base', 'http://localhost:3300')
const rate = Number(arg('rate', 300)) // messages per minute
const seconds = Number(arg('seconds', 60))
const csCount = Number(arg('cs', 20))
const phoneNumberId = arg('phone-number-id', '100000000000001')
const csEmail = arg('cs-email', 'cs@hema.test')
const csPassword = process.env.LOAD_CS_PASSWORD ?? 'Demo-Hema-2026!'
const secret = process.env.NUXT_META_APP_SECRET
if (!secret) throw new Error('NUXT_META_APP_SECRET is required (source .env first)')
// Allowlist, not a denylist: only loopback, or the one staging hostname named exactly in
// LOAD_ALLOW_REMOTE. A typo or a production hostname is refused.
const host = new URL(base).hostname
const allowed = ['localhost', '127.0.0.1', '[::1]', '::1']
if (!allowed.includes(host) && host !== process.env.LOAD_ALLOW_REMOTE) {
  throw new Error(`Refusing to load-test ${host}; only localhost or LOAD_ALLOW_REMOTE=<exact staging hostname>`)
}
if (/^(app\.)?hema\.(id|co\.id|co)$/i.test(host)) throw new Error(`Refusing to load-test the production host ${host}`)
{
  const h = await fetch(`${base}/api/health`).catch(() => null)
  if (!h?.ok) throw new Error(`${base}/api/health is not healthy; is the server running?`)
}
if (process.env.NUXT_DATABASE_OWNER_URL) {
  // Refuse a real channel: only a simulated one guarantees no message reaches a person.
  const sql = postgres(process.env.NUXT_DATABASE_OWNER_URL, { max: 1 })
  const [ch] = await sql`select (config->>'simulated')::boolean as simulated from channels where type = 'whatsapp' and external_id = ${phoneNumberId}`
  await sql.end()
  if (!ch) throw new Error(`no WhatsApp channel with phone_number_id ${phoneNumberId}`)
  if (!ch.simulated) throw new Error(`channel ${phoneNumberId} is a real channel; load-test only against a simulated one`)
} else if (!allowed.includes(host)) {
  throw new Error('NUXT_DATABASE_OWNER_URL (of the staging DB) is required for a remote target, to confirm the channel is simulated')
} else {
  console.warn('NUXT_DATABASE_OWNER_URL not set: cannot confirm the target channel is simulated; make sure it is')
}

const pct = (xs, p) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))])
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const tag = `load${Date.now()}`

// ---- CS sessions: one login, many concurrent clients (a CS agent = list + open chat + SSE) ----
async function loginCs() {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': base, 'cf-connecting-ip': '198.51.100.250' }, body: JSON.stringify({ email: csEmail, password: csPassword }) })
  if (!r.ok) throw new Error(`CS login failed: ${r.status}`)
  const cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const j = await r.json()
  if (j.next !== 'app') throw new Error(`CS account needs ${j.next}; use an account without 2FA for load tests`)
  return cookie
}

const csLat = []
let csErrors = 0
let stop = false
async function csAgent(cookie, i) {
  const h = { cookie, 'origin': base, 'cf-connecting-ip': `198.51.100.${(i % 200) + 1}` }
  const sse = new AbortController()
  fetch(`${base}/api/stream`, { headers: h, signal: sse.signal }).then(r => r.body?.getReader().read()).catch(() => {})
  while (!stop) {
    const t = performance.now()
    const r = await fetch(`${base}/api/conversations?status=open`, { headers: h }).catch(() => null)
    csLat.push(performance.now() - t)
    if (!r?.ok) csErrors++
    const items = r?.ok ? (await r.json()).items ?? [] : []
    const conv = items[Math.floor(Math.random() * Math.min(items.length, 10))]
    if (conv) {
      const t2 = performance.now()
      const m = await fetch(`${base}/api/conversations/${conv.id}/messages`, { headers: h }).catch(() => null)
      csLat.push(performance.now() - t2)
      if (!m?.ok) csErrors++
    }
    await sleep(2000 + Math.random() * 2000)
  }
  sse.abort()
}

// ---- Inbound burst ----
const ackLat = []
let ack5xx = 0
let ackOther = 0
async function sendOne(i) {
  // Senders must pass phone validation or the worker drops them (and the test measures nothing), so
  // these are well-formed numbers in one easy-to-spot block (+628990000xxxx). The real guard against
  // messaging a person is the target channel: it must be a simulated channel, which never calls Meta
  // and refuses to send at all in production (outbound.ts).
  const from = `628990000${String(1000 + (i % 500)).slice(-4)}`
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'load', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneNumberId }, contacts: [{ wa_id: from, profile: { name: `Load ${i % 500}` } }], messages: [{ id: `wamid.${tag}.${i}`, from, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: `${tag} pesan ${i}` } }] } }] }] })
  const t = performance.now()
  const r = await fetch(`${base}/api/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}` } }).catch(() => null)
  ackLat.push(performance.now() - t)
  if (!r || r.status >= 500) ack5xx++
  else if (!r.ok) ackOther++
}

const cookie = csCount > 0 ? await loginCs() : ''
const agents = Array.from({ length: csCount }, (_, i) => csAgent(cookie, i))
const total = Math.round((rate / 60) * seconds)
const gap = 60_000 / rate
console.log(`sending ${total} webhooks at ${rate}/min with ${csCount} CS clients (tag ${tag})`)
const t0 = Date.now()
const sends = []
for (let i = 0; i < total; i++) {
  sends.push(sendOne(i))
  await sleep(Math.max(0, t0 + (i + 1) * gap - Date.now()))
}
await Promise.all(sends)
const sentAt = Date.now()

// ---- Wait until every message is stored (worker throughput) ----
let stored = 0
let drainMs = null
if (process.env.NUXT_DATABASE_OWNER_URL) {
  const sql = postgres(process.env.NUXT_DATABASE_OWNER_URL, { max: 1 })
  while (Date.now() - sentAt < 120_000) {
    const [row] = await sql`select count(*)::int as n from messages where body like ${`${tag} %`}`
    stored = row.n
    if (stored >= total) {
      drainMs = Date.now() - sentAt
      break
    }
    await sleep(1000)
  }
  await sql.end()
}
stop = true
await Promise.all(agents)

const result = {
  tag,
  webhooks: { sent: total, ack5xx, ackOther, p50: pct(ackLat, 50), p95: pct(ackLat, 95), p99: pct(ackLat, 99) },
  stored: { count: stored, drainAfterLastSendMs: drainMs },
  cs: { clients: csCount, requests: csLat.length, errors: csErrors, p50: pct(csLat, 50), p95: pct(csLat, 95) }
}
console.log(JSON.stringify(result, null, 2))
const fails = []
if (ack5xx) fails.push('webhook 5xx')
if (result.webhooks.p95 > 500) fails.push('webhook ack p95 > 500 ms')
if (process.env.NUXT_DATABASE_OWNER_URL && stored < total) fails.push('not all messages stored within 120 s')
if (drainMs !== null && drainMs > 60_000) fails.push('drain > 60 s')
if (csCount && result.cs.p95 > 800) fails.push('CS p95 > 800 ms')
if (csErrors) fails.push('CS errors')
console.log(fails.length ? `FAIL: ${fails.join('; ')}` : 'PASS')
process.exit(fails.length ? 1 : 0)
