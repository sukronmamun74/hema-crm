import { and, eq, gt, gte, inArray, isNull } from 'drizzle-orm'
import webpush from 'web-push'
import { can } from '../../shared/utils/permissions'
import type { AppRole } from '../../shared/utils/permissions'
import * as schema from '../db/schema'
import type { ServiceCtx } from './context'
import { inWorkspace } from './context'
import { QUEUE, getQueue } from './queues'

/**
 * Web push (Fase 5, security.md §17 SEC-PUSH-*). Payloads are generic (title + relative URL),
 * recipients are computed here from current visibility, and only live sessions receive pushes.
 */

export interface PushConfig { publicKey: string, privateKey: string, subject: string }
export type PushKind = 'handoff' | 'inbound' | 'booking'
export interface PushJob { workspaceId: string, kind: PushKind, conversationId?: string }

export const MAX_SUBSCRIPTIONS_PER_USER = 10
const DEDUPE_SEC = 120
/** Mirrors SESSION_IDLE_MS in server/utils/auth.ts (the worker cannot use Nitro auto-imports). */
const SESSION_IDLE_MS = 8 * 60 * 60 * 1000
const PER_USER_PER_HOUR = 30

/** Known browser push services only (SEC-PUSH-2). */
export function isAllowedPushEndpoint(endpoint: string) {
  let u: URL
  try {
    u = new URL(endpoint)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || (u.port && u.port !== '443') || u.username || u.password || endpoint.length > 1000) return false
  const h = u.hostname.toLowerCase()
  return h === 'fcm.googleapis.com' || h === 'updates.push.services.mozilla.com' || h === 'web.push.apple.com'
    || h.endsWith('.notify.windows.com') || h.endsWith('.push.apple.com')
}

/** P-256 public key (65 bytes) and auth secret (16 bytes), base64url. */
export function validPushKeys(p256dh: string, auth: string) {
  const b64url = /^[\w-]+={0,2}$/
  if (!b64url.test(p256dh) || !b64url.test(auth)) return false
  const k = Buffer.from(p256dh, 'base64url')
  return k.length === 65 && k[0] === 0x04 && Buffer.from(auth, 'base64url').length === 16
}

const MESSAGES: Record<PushKind, { title: string, body: string }> = {
  handoff: { title: 'Chat perlu dibalas CS', body: 'AI menyerahkan percakapan ke tim. Buka inbox untuk membalas.' },
  inbound: { title: 'Pesan baru', body: 'Ada pesan baru dari pelanggan.' },
  booking: { title: 'Booking baru', body: 'Ada booking baru yang menunggu konfirmasi.' }
}

/** Fire-and-forget from request handlers and other workers. */
export async function queuePush(ctx: Pick<ServiceCtx, 'redis'>, job: PushJob) {
  // One job per kind+conversation per dedupe window: a message flood is not a job flood (litar L-PUSH-2).
  const bucket = Math.floor(Date.now() / (DEDUPE_SEC * 1000))
  const jobId = `push-${job.workspaceId}-${job.kind}-${job.conversationId ?? 'none'}-${bucket}`
  await getQueue(ctx.redis, QUEUE.push).add('push', job, { jobId, removeOnComplete: { age: DEDUPE_SEC }, removeOnFail: 100 })
}

/** Who may see this (SEC-PUSH-6): mirrors the inbox/booking visibility rules. */
export async function pushRecipients(ctx: ServiceCtx, job: PushJob): Promise<string[]> {
  const members = await ctx.db.select({ id: schema.users.id, role: schema.users.role }).from(schema.users)
    .where(and(eq(schema.users.workspaceId, job.workspaceId), eq(schema.users.active, true), isNull(schema.users.deletedAt)))
  const role = new Map(members.map(m => [m.id, m.role as AppRole]))
  let assigneeId: string | null = null
  if (job.conversationId) {
    const [conv] = await inWorkspace(ctx.db, job.workspaceId, tx => tx.select({ assigneeId: schema.conversations.assigneeId }).from(schema.conversations)
      .where(and(eq(schema.conversations.id, job.conversationId!), eq(schema.conversations.workspaceId, job.workspaceId))).limit(1))
    if (!conv) return []
    assigneeId = conv.assigneeId
  }
  if (job.kind === 'booking') {
    const managers = members.filter(m => can(m.role as AppRole, 'bookings:view_all')).map(m => m.id)
    return [...new Set([...managers, ...(assigneeId && can(role.get(assigneeId), 'bookings:view') ? [assigneeId] : [])])]
  }
  // A conversation with an assignee notifies that person; an unassigned one, everyone in the inbox.
  if (assigneeId) return can(role.get(assigneeId), 'inbox:view') ? [assigneeId] : []
  return members.filter(m => can(m.role as AppRole, 'inbox:view')).map(m => m.id)
}

export async function runPush(ctx: ServiceCtx, cfg: PushConfig | null, job: PushJob) {
  if (!cfg?.publicKey || !cfg.privateKey) return 0
  const users = await pushRecipients(ctx, job)
  if (!users.length) return 0
  const now = new Date()
  // Live sessions only: logout, revoke, expiry and deactivation all stop pushes (SEC-PUSH-4).
  const subs = await inWorkspace(ctx.db, job.workspaceId, tx => tx.select({
    id: schema.pushSubscriptions.id, userId: schema.pushSubscriptions.userId, endpoint: schema.pushSubscriptions.endpoint,
    p256dh: schema.pushSubscriptions.p256dh, auth: schema.pushSubscriptions.auth
  }).from(schema.pushSubscriptions)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.pushSubscriptions.sessionId))
    .innerJoin(schema.users, eq(schema.users.id, schema.pushSubscriptions.userId))
    .where(and(
      eq(schema.pushSubscriptions.workspaceId, job.workspaceId), inArray(schema.pushSubscriptions.userId, users),
      isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, now),
      // Same rules as resolveSession: idle timeout, password change, deactivated user (litar L-PUSH-1).
      gt(schema.sessions.lastSeenAt, new Date(now.getTime() - SESSION_IDLE_MS)),
      gte(schema.sessions.createdAt, schema.users.passwordChangedAt), eq(schema.users.active, true)
    )))
  const msg = MESSAGES[job.kind]
  const url = job.kind === 'booking' ? '/bookings' : job.conversationId ? `/inbox/${job.conversationId}` : '/inbox'
  const payload = JSON.stringify({ title: msg.title, body: msg.body, url, tag: `${job.kind}:${job.conversationId ?? ''}` })
  const allowedUsers = new Set<string>()
  for (const u of new Set(subs.map(s => s.userId))) {
    // Dedupe per user+kind+conversation, and a per-user hourly cap (SEC-PUSH-8).
    const fresh = await ctx.redis.set(`push:d:${u}:${job.kind}:${job.conversationId ?? '-'}`, '1', 'EX', DEDUPE_SEC, 'NX')
    if (!fresh) continue
    const k = `push:rate:${u}`
    const n = await ctx.redis.incr(k)
    if (n === 1) await ctx.redis.expire(k, 3600)
    if (n <= PER_USER_PER_HOUR) allowedUsers.add(u)
  }
  let sent = 0
  for (const s of subs) {
    if (!allowedUsers.has(s.userId) || !isAllowedPushEndpoint(s.endpoint)) continue
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        TTL: 3600, urgency: 'normal', timeout: 5000, vapidDetails: { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey }
      })
      sent++
      await inWorkspace(ctx.db, job.workspaceId, tx => tx.update(schema.pushSubscriptions).set({ lastSuccessAt: new Date() }).where(eq(schema.pushSubscriptions.id, s.id)))
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      // Gone or invalid: the browser dropped it (SEC-PUSH-4).
      if (status === 404 || status === 410) {
        await inWorkspace(ctx.db, job.workspaceId, tx => tx.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id)))
      } else {
        ctx.log.warn({ status: status ?? null, subscriptionId: s.id }, 'web push failed')
      }
    }
  }
  return sent
}

/** Maintenance: drop subscriptions of revoked/expired sessions or inactive users. */
export async function purgePushSubscriptions(ctx: ServiceCtx) {
  const now = new Date()
  const workspaces = await ctx.db.select({ id: schema.workspaces.id }).from(schema.workspaces)
  for (const ws of workspaces) {
    await inWorkspace(ctx.db, ws.id, async (tx) => {
      const rows = await tx.select({ id: schema.pushSubscriptions.id, revokedAt: schema.sessions.revokedAt, expiresAt: schema.sessions.expiresAt, active: schema.users.active })
        .from(schema.pushSubscriptions)
        .innerJoin(schema.sessions, eq(schema.sessions.id, schema.pushSubscriptions.sessionId))
        .innerJoin(schema.users, eq(schema.users.id, schema.pushSubscriptions.userId))
        .where(eq(schema.pushSubscriptions.workspaceId, ws.id))
      const dead = rows.filter(r => r.revokedAt || r.expiresAt <= now || !r.active).map(r => r.id)
      if (dead.length) await tx.delete(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.id, dead))
    })
  }
}
