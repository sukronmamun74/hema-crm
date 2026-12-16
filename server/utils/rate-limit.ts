import type { H3Event } from 'h3'
// Fixed-window rate limiter backed by Valkey; falls back to process memory when no Valkey
// is configured (local dev). SEC-AUTH-3
const memory = new Map<string, { count: number, resetAt: number }>()

export interface RateLimitResult { allowed: boolean, remaining: number, retryAfter: number }

export async function hitRateLimit(key: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const redis = useRedis()
  if (redis) {
    try {
      if (redis.status === 'wait') await redis.connect()
      const k = `rl:${key}`
      const results = await redis.multi().incr(k).expire(k, windowSec, 'NX').ttl(k).exec()
      const count = Number(results?.[0]?.[1] ?? 0)
      const ttl = Number(results?.[2]?.[1] ?? windowSec)
      return { allowed: count <= limit, remaining: Math.max(0, limit - count), retryAfter: ttl > 0 ? ttl : windowSec }
    } catch (err) {
      useLogger().warn({ err }, 'rate limit: valkey unavailable, using memory')
    }
  }
  const now = Date.now()
  const entry = memory.get(key)
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSec * 1000 })
    return { allowed: true, remaining: limit - 1, retryAfter: windowSec }
  }
  entry.count++
  return { allowed: entry.count <= limit, remaining: Math.max(0, limit - entry.count), retryAfter: Math.ceil((entry.resetAt - now) / 1000) }
}

/** Throws 429 when over the limit. */
export async function enforceRateLimit(event: H3Event, key: string, limit: number, windowSec: number) {
  const r = await hitRateLimit(key, limit, windowSec)
  if (!r.allowed) {
    setHeader(event, 'Retry-After', r.retryAfter)
    throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak percobaan. Coba lagi beberapa saat lagi.' })
  }
}
