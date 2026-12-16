import type { H3Event } from 'h3'

/**
 * Client IP. Production traffic arrives only through the Cloudflare Tunnel (the origin has no
 * public port), so CF-Connecting-IP is set by Cloudflare and cannot be spoofed by clients.
 */
export function clientIp(event: H3Event): string | null {
  const cf = getHeader(event, 'cf-connecting-ip')
  if (cf && /^[0-9a-f.:]{3,45}$/i.test(cf)) return cf
  return event.node.req.socket.remoteAddress ?? null
}

export function userAgent(event: H3Event): string | null {
  return getHeader(event, 'user-agent')?.slice(0, 300) ?? null
}
