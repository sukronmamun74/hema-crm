import type { H3Event } from 'h3'

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_ACTION = 'lead_form'
/** The chat widget's challenge runs inside our own iframe page, so its hostname is the app's. */
export const TURNSTILE_WEBCHAT_ACTION = 'webchat'

type TurnstileCheck = { action: string, hosts: (event: H3Event) => string[] }
const LEAD_FORM: TurnstileCheck = { action: TURNSTILE_ACTION, hosts: allowedFormHosts }
export const WEBCHAT_CHECK: TurnstileCheck = { action: TURNSTILE_WEBCHAT_ACTION, hosts: appHosts }

/**
 * Cloudflare Turnstile server check (SEC-PUB-1): success, expected action and hostname, bound to
 * the client IP. Without a secret key the check is skipped only in development; production fails closed.
 */
export async function verifyTurnstile(event: H3Event, token: string | undefined, check: TurnstileCheck = LEAD_FORM): Promise<boolean> {
  const secret = useRuntimeConfig(event).turnstile.secretKey
  if (!secret) {
    if (import.meta.dev) return true
    useLogger().error('turnstile secret missing; rejecting public form')
    return false
  }
  if (!token) return false
  const form = new URLSearchParams({ secret, response: token })
  const ip = clientIp(event)
  if (ip) form.set('remoteip', ip)
  try {
    const res = await fetch(SITEVERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(8000), redirect: 'error' })
    const data = await res.json() as { 'success'?: boolean, 'action'?: string, 'hostname'?: string, 'error-codes'?: string[] }
    if (!data.success || data.action !== check.action) return false
    const allowed = check.hosts(event)
    // Production must name its website(s); dev without origins accepts any hostname.
    if (allowed.length === 0) return !!import.meta.dev
    return !!data.hostname && allowed.includes(data.hostname)
  } catch (err) {
    useLogger().warn({ err: (err as Error).message }, 'turnstile siteverify failed')
    return false
  }
}

export function allowedFormOrigins(event: H3Event): string[] {
  return useRuntimeConfig(event).leadForm.origins.split(',').map(s => s.trim()).filter(Boolean)
}

function allowedFormHosts(event: H3Event) {
  return allowedFormOrigins(event).map((o) => {
    try {
      return new URL(o).hostname
    } catch {
      return ''
    }
  }).filter(Boolean)
}

function appHosts(event: H3Event) {
  try {
    return [new URL(useRuntimeConfig(event).siteUrl).hostname]
  } catch {
    return []
  }
}

/** CORS only for configured origins; nothing is reflected otherwise. */
export function applyFormCors(event: H3Event) {
  const origin = getRequestHeader(event, 'origin')
  if (!origin || !allowedFormOrigins(event).includes(origin)) return false
  setResponseHeaders(event, {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin'
  })
  return true
}
