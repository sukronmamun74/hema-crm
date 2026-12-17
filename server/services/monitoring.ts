/**
 * Error reporting + heartbeats (roadmap 4.4, NFR-04). Speaks the Sentry envelope protocol, which
 * Sentry and self-hosted GlitchTip both accept, without an SDK: no request bodies, cookies or
 * headers are ever sent, and messages are scrubbed of phone numbers, emails and tokens first
 * (UU PDP: customer data must not leave for a third party through error reports).
 * Shared by the Nitro app and the worker; every call is a no-op until configured.
 */
import { randomUUID } from 'node:crypto'

type Level = 'error' | 'warning' | 'info'
type Cfg = { dsn: { envelopeUrl: string, auth: string } | null, environment: string, release: string, service: string }
let cfg: Cfg = { dsn: null, environment: 'development', release: 'dev', service: 'app' }

const MAX_PER_MINUTE = 30
let windowStart = 0
let windowCount = 0
const recent = new Map<string, number>()

export function parseDsn(dsn: string | undefined): Cfg['dsn'] {
  if (!dsn) return null
  try {
    const u = new URL(dsn)
    const project = u.pathname.replace(/^\/+|\/+$/g, '')
    if (!u.username || !/^\d+$/.test(project) || u.protocol !== 'https:') return null
    return {
      envelopeUrl: `${u.protocol}//${u.host}/api/${project}/envelope/`,
      auth: `Sentry sentry_version=7, sentry_key=${u.username}, sentry_client=hema-crm/1.0`
    }
  } catch {
    return null
  }
}

export function configureMonitoring(input: { dsn?: string, environment?: string, release?: string, service: string }) {
  cfg = { dsn: parseDsn(input.dsn), environment: input.environment || 'production', release: input.release || 'unknown', service: input.service }
  return !!cfg.dsn
}

/** Removes personal data and secrets from free text before it leaves the server. */
export function scrub(text: string): string {
  return text
    .replace(/\b(?:sk|pk|rk|whsec|EAA)[\w-]{10,}/g, '[secret]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[token]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\+?\d[\d .-]{6,}\d/g, '[number]')
    .slice(0, 1000)
}

/**
 * Some errors quote the input that broke them: JSON SyntaxErrors echo the payload and database
 * errors echo row values. For those only the type and SQLSTATE code leave the server.
 */
function errorValue(err: Error): string {
  const code = (err as { code?: unknown }).code
  if (typeof code === 'string' && /^(?=.*\d)[0-9A-Z]{5}$/.test(code)) return `database error (SQLSTATE ${code})`
  if (err.name === 'PostgresError' || /postgres/i.test(err.constructor?.name ?? '')) return 'database error'
  if (err instanceof SyntaxError) return 'syntax error in input'
  return scrub(err.message || '')
}

function allow(key: string) {
  const now = Date.now()
  if (now - windowStart > 60_000) {
    windowStart = now
    windowCount = 0
  }
  // Same error at most once a minute; a flood of different errors is capped too.
  if ((recent.get(key) ?? 0) > now - 60_000 || windowCount >= MAX_PER_MINUTE) return false
  recent.set(key, now)
  if (recent.size > 500) recent.clear()
  windowCount++
  return true
}

function frames(stack: string | undefined) {
  if (!stack) return undefined
  const out = stack.split('\n').slice(1, 30).map((l) => {
    const m = l.match(/at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/)
    return m ? { function: m[1] ?? '<anonymous>', filename: m[2]!.replace(/^.*\/(\.output|server|worker|node_modules)\//, '$1/'), lineno: Number(m[3]), colno: Number(m[4]) } : null
  }).filter(f => f !== null)
  return out.length ? { frames: out.reverse() } : undefined
}

export function buildEvent(level: Level, body: { message?: string, error?: Error }, tags: Record<string, string> = {}) {
  const event: Record<string, unknown> = {
    event_id: randomUUID().replace(/-/g, ''),
    timestamp: Date.now() / 1000,
    platform: 'node',
    level,
    environment: cfg.environment,
    release: cfg.release,
    tags: { service: cfg.service, ...tags }
  }
  if (body.error) {
    event.exception = { values: [{ type: body.error.name || 'Error', value: errorValue(body.error), stacktrace: frames(body.error.stack) }] }
  } else {
    event.message = { formatted: scrub(body.message ?? '') }
  }
  return event
}

async function send(event: Record<string, unknown>) {
  if (!cfg.dsn) return false
  const envelope = `${JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`
  try {
    const r = await fetch(cfg.dsn.envelopeUrl, { method: 'POST', body: envelope, headers: { 'content-type': 'application/x-sentry-envelope', 'x-sentry-auth': cfg.dsn.auth }, signal: AbortSignal.timeout(5000), redirect: 'error' })
    return r.ok
  } catch {
    return false
  }
}

export function reportError(error: unknown, tags: Record<string, string> = {}) {
  const err = error instanceof Error ? error : new Error(String(error))
  if (!cfg.dsn || !allow(`e:${err.name}:${err.message}`)) return
  void send(buildEvent('error', { error: err }, tags))
}

export function reportMessage(message: string, level: Level = 'warning', tags: Record<string, string> = {}) {
  if (!cfg.dsn || !allow(`m:${message}`)) return
  void send(buildEvent(level, { message }, tags))
}

/** Push heartbeat (Uptime Kuma "Push" monitor / healthchecks.io): silence = alert. */
export async function heartbeat(url: string | undefined, status: 'up' | 'down' = 'up', msg = 'OK') {
  if (!url || !/^https:\/\//.test(url)) return false
  try {
    const u = new URL(url)
    u.searchParams.set('status', status)
    u.searchParams.set('msg', msg)
    const r = await fetch(u, { signal: AbortSignal.timeout(5000), redirect: 'error' })
    return r.ok
  } catch {
    return false
  }
}
