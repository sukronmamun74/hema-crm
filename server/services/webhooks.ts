import { createHmac, randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { BlockList, isIP } from 'node:net'
import type { LookupFunction } from 'node:net'
import { and, arrayContains, asc, eq, inArray, lte, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { WebhookEvent } from '../db/schema'
import { decryptString } from '../utils/crypto'
import type { AppTx, ServiceCtx } from './context'
import { inWorkspace } from './context'
import { reportMessage } from './monitoring'

/**
 * Outbound webhooks (Fase 5, security.md §17 SEC-OWH-*): an outbox row is written in the same
 * transaction as the change, and the worker delivers it with a pinned, validated address.
 */

export const MAX_ENDPOINTS = 5
export const MAX_ATTEMPTS = 6
/** Delay before attempt n+1 (after n failures). */
const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 6 * 3_600_000]
export const DISABLE_AFTER_FAILURES = 20
const CONNECT_TIMEOUT_MS = 3_000
const TOTAL_TIMEOUT_MS = 10_000
const MAX_RESPONSE_BYTES = 1024
// Lease must outlast a whole batch of slow receivers (BATCH × 10 s), or another replica re-sends (litar L-OWH-3).
const BATCH = 10
const LEASE_MS = 4 * 60_000

const BLOCKED_SUFFIXES = ['.local', '.internal', '.localhost', '.localdomain', '.lan', '.home', '.home.arpa', '.arpa', '.test', '.invalid', '.example', '.onion', '.corp', '.intranet']

export type UrlRejection = 'invalid' | 'not_https' | 'port' | 'credentials' | 'ip_literal' | 'private_host' | 'own_domain' | 'too_long'
export const URL_REJECTION_LABEL: Record<UrlRejection, string> = {
  invalid: 'URL tidak valid',
  not_https: 'URL harus https',
  port: 'Hanya port 443 yang diizinkan',
  credentials: 'URL tidak boleh berisi username/password',
  ip_literal: 'Gunakan nama domain, bukan alamat IP',
  private_host: 'Domain internal tidak diizinkan',
  own_domain: 'Tidak boleh mengarah ke aplikasi ini sendiri',
  too_long: 'URL terlalu panjang'
}

/** Static checks on save (SEC-OWH-2). The DNS check happens at every send (SEC-OWH-3). */
export function validateWebhookUrl(raw: string, appHosts: string[] = []): { ok: true, url: string } | { ok: false, reason: UrlRejection } {
  if (raw.length > 500) return { ok: false, reason: 'too_long' }
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  if (u.protocol !== 'https:') return { ok: false, reason: 'not_https' }
  if (u.port && u.port !== '443') return { ok: false, reason: 'port' }
  if (u.username || u.password) return { ok: false, reason: 'credentials' }
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (host.startsWith('[') || isIP(host)) return { ok: false, reason: 'ip_literal' }
  // Numeric-looking hosts (e.g. "2130706433", "0x7f.1") that some resolvers treat as IPs.
  if (/^[\d.]+$/.test(host) || /^0x[\da-f]+/i.test(host)) return { ok: false, reason: 'ip_literal' }
  if (!host.includes('.') || host === 'localhost' || BLOCKED_SUFFIXES.some(s => host.endsWith(s))) return { ok: false, reason: 'private_host' }
  if (appHosts.some(h => h && (host === h || host.endsWith(`.${h}`)))) return { ok: false, reason: 'own_domain' }
  u.hash = ''
  return { ok: true, url: u.toString() }
}

const blocked = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
] as const) blocked.addSubnet(net, prefix, 'ipv4')
for (const [net, prefix] of [
  ['::', 96], ['::ffff:0:0:0', 96], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32],
  ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]
] as const) blocked.addSubnet(net, prefix, 'ipv6')

/** "::ffff:1.2.3.4" or "::ffff:102:304" (any case, optional zero prefix) → "1.2.3.4". */
function mappedV4(ip: string) {
  const m = /^(?:0{0,4}:){0,5}:?ffff:(.+)$/i.exec(ip)
  if (!m) return undefined
  const tail = m[1]!
  if (isIP(tail) === 4) return tail
  const hex = /^([\da-f]{1,4}):([\da-f]{1,4})$/i.exec(tail)
  if (!hex) return undefined
  const hi = Number.parseInt(hex[1]!, 16)
  const lo = Number.parseInt(hex[2]!, 16)
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.')
}

/** Public unicast only (SEC-OWH-3). IPv4-mapped IPv6 is checked as IPv4 (::ffff:0:0/96 is not in the list: Node's BlockList would then match every IPv4 address). */
export function isPublicAddress(ip: string) {
  const v = isIP(ip)
  if (!v) return false
  const mapped = v === 6 ? mappedV4(ip) : undefined
  if (mapped) return !blocked.check(mapped, 'ipv4')
  return !blocked.check(ip, v === 4 ? 'ipv4' : 'ipv6')
}

export function signBody(secret: string, timestamp: string, body: string) {
  return `v1=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`
}

export type DeliveryOutcome = { ok: true, status: number } | { ok: false, error: string, status?: number }

/** One HTTPS POST to a validated URL, pinned to an address that passed the check. */
export async function postWebhook(url: string, headers: Record<string, string>, body: string, appHosts: string[] = []): Promise<DeliveryOutcome> {
  const v = validateWebhookUrl(url, appHosts)
  if (!v.ok) return { ok: false, error: 'blocked_url' }
  const u = new URL(v.url)
  let addrs: { address: string, family: number }[]
  try {
    addrs = await lookup(u.hostname, { all: true, verbatim: true })
  } catch {
    return { ok: false, error: 'dns' }
  }
  // Any non-public address in the answer → refuse (no "pick the good one" games).
  if (!addrs.length || addrs.some(a => !isPublicAddress(a.address))) return { ok: false, error: 'blocked_address' }
  const pinned = addrs[0]!
  const pinnedLookup: LookupFunction = (_host, opts, cb) => {
    if ((opts as { all?: boolean }).all) (cb as unknown as (e: null, a: { address: string, family: number }[]) => void)(null, [pinned])
    else cb(null, pinned.address, pinned.family)
  }

  return new Promise((resolve) => {
    let done = false
    const finish = (o: DeliveryOutcome) => {
      if (done) return
      done = true
      clearTimeout(total)
      clearTimeout(connect)
      resolve(o)
    }
    const req = request(u, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body).toString(), 'user-agent': 'HEMA-CRM-Webhook/1', ...headers },
      lookup: pinnedLookup,
      servername: u.hostname,
      agent: false
    }, (res) => {
      let read = 0
      res.on('data', (chunk: Buffer) => {
        read += chunk.length
        if (read > MAX_RESPONSE_BYTES) res.destroy()
      })
      const status = res.statusCode ?? 0
      const end = () => finish(status >= 200 && status < 300 ? { ok: true, status } : { ok: false, error: status >= 300 && status < 400 ? 'redirect' : 'http_status', status })
      res.on('end', end)
      res.on('close', end)
      res.on('error', end)
    })
    const total = setTimeout(() => {
      req.destroy()
      finish({ ok: false, error: 'timeout' })
    }, TOTAL_TIMEOUT_MS)
    const connect = setTimeout(() => {
      req.destroy()
      finish({ ok: false, error: 'connect_timeout' })
    }, CONNECT_TIMEOUT_MS)
    req.on('socket', s => s.once('secureConnect', () => clearTimeout(connect)))
    req.on('error', err => finish({ ok: false, error: /certificate|self.signed|CERT/i.test(err.message) ? 'tls' : 'network' }))
    req.end(body)
  })
}

export const DELIVERY_ERROR_LABEL: Record<string, string> = {
  blocked_url: 'URL ditolak',
  dns: 'Domain tidak ditemukan',
  blocked_address: 'Domain mengarah ke alamat internal',
  redirect: 'Server membalas redirect (tidak diikuti)',
  http_status: 'Server membalas error',
  timeout: 'Waktu habis',
  connect_timeout: 'Tidak bisa tersambung',
  tls: 'Sertifikat HTTPS bermasalah',
  network: 'Gangguan jaringan',
  endpoint_inactive: 'Endpoint nonaktif'
}

/**
 * Queue one event for every active endpoint subscribed to it. Call inside the transaction that
 * makes the change (SEC-OWH-8). The payload holds IDs and status only, no contact data (SEC-OWH-7).
 */
export async function emitWebhook(tx: AppTx, workspaceId: string, event: WebhookEvent, data: Record<string, unknown>, endpointIds?: string[]) {
  const endpoints = await tx.select({ id: schema.webhookEndpoints.id }).from(schema.webhookEndpoints).where(and(
    eq(schema.webhookEndpoints.workspaceId, workspaceId), eq(schema.webhookEndpoints.active, true),
    endpointIds ? inArray(schema.webhookEndpoints.id, endpointIds) : arrayContains(schema.webhookEndpoints.events, [event])
  ))
  if (!endpoints.length) return 0
  const eventId = randomUUID()
  const payload = { id: eventId, event, created_at: new Date().toISOString(), data }
  await tx.insert(schema.webhookDeliveries).values(endpoints.map(e => ({ workspaceId, endpointId: e.id, event, eventId, payload })))
  return endpoints.length
}

/** Worker: deliver due outbox rows, workspace by workspace. */
export async function dispatchWebhooks(ctx: ServiceCtx, appHosts: string[] = []) {
  const workspaces = await ctx.db.select({ id: schema.workspaces.id }).from(schema.workspaces)
  let sent = 0
  for (const ws of workspaces) sent += await dispatchWorkspace(ctx, ws.id, appHosts)
  return sent
}

async function dispatchWorkspace(ctx: ServiceCtx, workspaceId: string, appHosts: string[]) {
  const now = new Date()
  // Claim a batch with a lease so a crashed worker's rows come back later.
  const claimed = await inWorkspace(ctx.db, workspaceId, async (tx) => {
    const due = await tx.select({ id: schema.webhookDeliveries.id }).from(schema.webhookDeliveries).where(and(
      eq(schema.webhookDeliveries.workspaceId, workspaceId), inArray(schema.webhookDeliveries.status, ['pending', 'failed']),
      lte(schema.webhookDeliveries.nextAttemptAt, now)
    )).orderBy(asc(schema.webhookDeliveries.nextAttemptAt)).limit(BATCH).for('update', { skipLocked: true })
    if (!due.length) return []
    return tx.update(schema.webhookDeliveries).set({ nextAttemptAt: new Date(now.getTime() + LEASE_MS), attempts: sql`${schema.webhookDeliveries.attempts} + 1` })
      .where(inArray(schema.webhookDeliveries.id, due.map(d => d.id))).returning()
  })
  if (!claimed.length) return 0
  const endpointIds = [...new Set(claimed.map(d => d.endpointId))]
  const endpoints = await inWorkspace(ctx.db, workspaceId, tx => tx.select().from(schema.webhookEndpoints)
    .where(and(eq(schema.webhookEndpoints.workspaceId, workspaceId), inArray(schema.webhookEndpoints.id, endpointIds))))
  const byId = new Map(endpoints.map(e => [e.id, e]))
  let sent = 0
  for (const d of claimed) {
    const ep = byId.get(d.endpointId)
    let outcome: DeliveryOutcome
    if (!ep || !ep.active) {
      outcome = { ok: false, error: 'endpoint_inactive' }
    } else {
      const body = JSON.stringify(d.payload)
      const ts = Math.floor(Date.now() / 1000).toString()
      const secret = decryptString(ep.secretEnc, ctx.config.encryptionKey)
      outcome = await postWebhook(ep.url, {
        'x-hema-event': d.event, 'x-hema-event-id': d.eventId, 'x-hema-timestamp': ts, 'x-hema-signature': signBody(secret, ts, body)
      }, body, appHosts)
    }
    await recordOutcome(ctx, workspaceId, d, ep ?? null, outcome)
    if (outcome.ok) sent++
  }
  return sent
}

async function recordOutcome(ctx: ServiceCtx, workspaceId: string, d: typeof schema.webhookDeliveries.$inferSelect, ep: typeof schema.webhookEndpoints.$inferSelect | null, o: DeliveryOutcome) {
  const now = new Date()
  const final = !o.ok && (d.attempts >= MAX_ATTEMPTS || o.error === 'endpoint_inactive')
  await inWorkspace(ctx.db, workspaceId, async (tx) => {
    await tx.update(schema.webhookDeliveries).set(o.ok
      ? { status: 'sent', sentAt: now, responseStatus: o.status, lastError: null }
      : { status: final ? 'dead' : 'failed', responseStatus: o.status ?? null, lastError: o.error, nextAttemptAt: new Date(now.getTime() + (BACKOFF_MS[d.attempts - 1] ?? BACKOFF_MS.at(-1)!)) })
      .where(eq(schema.webhookDeliveries.id, d.id))
    if (!ep) return
    if (o.ok) {
      await tx.update(schema.webhookEndpoints).set({ consecutiveFailures: 0, lastStatus: 'ok', lastAttemptAt: now }).where(eq(schema.webhookEndpoints.id, ep.id))
      return
    }
    if (o.error === 'endpoint_inactive') return
    const [row] = await tx.update(schema.webhookEndpoints).set({ consecutiveFailures: sql`${schema.webhookEndpoints.consecutiveFailures} + 1`, lastStatus: o.error, lastAttemptAt: now })
      .where(eq(schema.webhookEndpoints.id, ep.id)).returning({ fails: schema.webhookEndpoints.consecutiveFailures, active: schema.webhookEndpoints.active })
    if (row && row.active && row.fails >= DISABLE_AFTER_FAILURES) {
      await tx.update(schema.webhookEndpoints).set({ active: false, disabledReason: 'too_many_failures', updatedAt: now }).where(eq(schema.webhookEndpoints.id, ep.id))
      // Log without the URL (SEC-OWH-9).
      ctx.log.warn({ endpointId: ep.id, workspaceId }, 'webhook endpoint disabled after repeated failures')
      reportMessage('Webhook endpoint disabled after repeated failures', 'warning', { alert: 'webhook_disabled' })
    }
  })
}

/** Retention: delivery history is kept 30 days (SEC-OWH-9). */
export async function purgeWebhookDeliveries(ctx: ServiceCtx) {
  const cutoff = new Date(Date.now() - 30 * 86_400_000)
  const workspaces = await ctx.db.select({ id: schema.workspaces.id }).from(schema.workspaces)
  for (const ws of workspaces) {
    await inWorkspace(ctx.db, ws.id, tx => tx.delete(schema.webhookDeliveries).where(and(
      eq(schema.webhookDeliveries.workspaceId, ws.id), lte(schema.webhookDeliveries.createdAt, cutoff))))
  }
}

/** Minimal lead payload: IDs, status and value, never contact data (SEC-OWH-7). */
export function leadPayload(lead: typeof schema.leads.$inferSelect, extra: Record<string, unknown> = {}) {
  return {
    lead_id: lead.id, status: lead.status, stage_id: lead.stageId, pipeline_id: lead.pipelineId,
    value_idr: lead.valueIdr ?? null, source_channel: (lead.source as { channel?: string } | null)?.channel ?? null, ...extra
  }
}

export function bookingPayload(b: typeof schema.bookings.$inferSelect) {
  return {
    booking_id: b.id, status: b.status, source: b.source, slot_start: b.slotStart.toISOString(), slot_end: b.slotEnd.toISOString(),
    lead_id: b.leadId ?? null
  }
}
