/**
 * CSRF defence for cookie-authenticated APIs (SEC-HD-4): state-changing requests must come
 * from our own origin. Webhooks and public endpoints have their own verification.
 */
export const CSRF_EXEMPT = /^\/api\/(webhooks|public)\//

export function isSameOriginRequest(headers: { origin?: string | null, secFetchSite?: string | null, host?: string | null, forwardedHost?: string | null }): boolean {
  if (headers.secFetchSite) return headers.secFetchSite === 'same-origin' || headers.secFetchSite === 'none'
  if (!headers.origin) return false
  try {
    const originHost = new URL(headers.origin).host
    const host = headers.forwardedHost ?? headers.host
    return !!host && originHost === host
  } catch {
    return false
  }
}
