import { createHmac, randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { H3Event } from 'h3'

// Website chat widget (FR-CHAN-08). The visitor holds a signed, stateless token
// "<visitorId>.<channelId>.<issuedAt base36>.<hmac>" kept in the widget iframe's localStorage: third-party
// cookies are blocked by modern browsers, partitioned storage is not. The HMAC key is derived
// from NUXT_ENCRYPTION_KEY with a purpose label, so it can't be confused with other tokens.

const WIDGET_KEY_RE = /^[A-Za-z0-9_-]{20,64}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function mac(data: string) {
  return createHmac('sha256', `webchat-v1:${useRuntimeConfig().encryptionKey}`).update(data).digest('base64url')
}

/** A leaked token stops working after this; the widget then simply starts a new chat (litar L-3). */
export const VISITOR_TOKEN_TTL_SEC = 30 * 86_400

export function issueVisitorToken(channelId: string, now = Date.now()) {
  const visitorId = randomUUID()
  const iat = Math.floor(now / 1000).toString(36)
  const data = `${visitorId}.${channelId}.${iat}`
  return { visitorId, token: `${data}.${mac(data)}` }
}

export function verifyVisitorToken(token: string | undefined, now = Date.now()) {
  if (!token || token.length > 200) return null
  const [visitorId, channelId, iat, sig, ...rest] = token.split('.')
  if (rest.length || !visitorId || !channelId || !iat || !sig || !UUID_RE.test(visitorId) || !UUID_RE.test(channelId) || !/^[0-9a-z]{1,10}$/.test(iat)) return null
  if (!safeEqual(sig, mac(`${visitorId}.${channelId}.${iat}`))) return null
  const age = Math.floor(now / 1000) - Number.parseInt(iat, 36)
  return age >= -300 && age <= VISITOR_TOKEN_TTL_SEC ? { visitorId, channelId } : null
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
