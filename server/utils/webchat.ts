import { createHmac, randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { H3Event } from 'h3'

// Website chat widget (FR-CHAN-08). The visitor holds a signed, stateless token
// "<visitorId>.<channelId>.<hmac>" kept in the widget iframe's localStorage: third-party
// cookies are blocked by modern browsers, partitioned storage is not. The HMAC key is derived
// from NUXT_ENCRYPTION_KEY with a purpose label, so it can't be confused with other tokens.

const WIDGET_KEY_RE = /^[A-Za-z0-9_-]{20,64}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function mac(data: string) {
  return createHmac('sha256', `webchat-v1:${useRuntimeConfig().encryptionKey}`).update(data).digest('base64url')
}

export function issueVisitorToken(channelId: string) {
  const visitorId = randomUUID()
  return { visitorId, token: `${visitorId}.${channelId}.${mac(`${visitorId}.${channelId}`)}` }
}

export function verifyVisitorToken(token: string | undefined) {
  if (!token || token.length > 200) return null
  const [visitorId, channelId, sig] = token.split('.')
  if (!visitorId || !channelId || !sig || !UUID_RE.test(visitorId) || !UUID_RE.test(channelId)) return null
  return safeEqual(sig, mac(`${visitorId}.${channelId}`)) ? { visitorId, channelId } : null
}

export async function loadWebchatChannel(by: { key?: string, id?: string }) {
  if (by.key !== undefined && !WIDGET_KEY_RE.test(by.key)) return null
  const [ch] = await useDb().select().from(schema.channels).where(and(
    eq(schema.channels.type, 'webchat'),
    by.key !== undefined ? eq(schema.channels.externalId, by.key) : eq(schema.channels.id, by.id!)
  )).limit(1)
  return ch && ch.status === 'active' ? ch : null
}

/** Token from the request → visitor + active channel, or 401. */
export async function requireVisitor(event: H3Event) {
  const v = verifyVisitorToken(getHeader(event, 'x-chat-token'))
  const channel = v ? await loadWebchatChannel({ id: v.channelId }) : null
  if (!v || !channel) throw createError({ statusCode: 401, statusMessage: 'Sesi chat tidak valid' })
  return { visitorId: v.visitorId, channel }
}

/** Origins allowed to embed the widget, as CSP frame-ancestors sources. */
export function frameAncestors(origins: string[] | undefined) {
  const safe = (origins ?? []).filter(o => /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(o) || (import.meta.dev && /^http:\/\/localhost(:\d{1,5})?$/.test(o)))
  return safe.length ? safe.join(' ') : '\'none\''
}

export function newWidgetKey() {
  return randomToken(18) // 24 base64url chars
}
