import Redis from 'ioredis'
import { afterAll, describe, expect, it } from 'vitest'
import { RESERVE_TTL_MS, RESERVE_USD, reserveBudget } from '../../server/services/ai/core'

// Needs a real Valkey/Redis (the reservation is a Lua script); skipped when none is configured.
const url = process.env.NUXT_REDIS_URL
// CI must run this suite against a real Valkey: skipping there would hide a broken budget cap.
if (!url && process.env.CI) throw new Error('NUXT_REDIS_URL is required in CI for budget-reserve tests')
const d = url ? describe : describe.skip

d('AI budget reservation', () => {
  const redis = new Redis(url ?? '', { lazyConnect: true, maxRetriesPerRequest: 1 })
  const key = `test:ai:reserved:${crypto.randomUUID()}`
  afterAll(async () => {
    await redis.del(key)
    redis.disconnect()
  })

  it('refuses once spent + in-flight reservations would pass the limit', async () => {
    // Spent leaves room for exactly two draft reservations, not three.
    const limitUsd = 10
    const spentUsd = limitUsd - RESERVE_USD.draft * 2.5
    const a = await reserveBudget(redis, key, { spentUsd, limitUsd, kind: 'draft' })
    const b = await reserveBudget(redis, key, { spentUsd, limitUsd, kind: 'draft' })
    const c = await reserveBudget(redis, key, { spentUsd, limitUsd, kind: 'draft' })
    expect(a).toBeTypeOf('function')
    expect(b).toBeTypeOf('function')
    expect(c).toBeNull()
    await a!()
    await a!() // releasing twice is harmless
    expect(await reserveBudget(redis, key, { spentUsd, limitUsd, kind: 'draft' })).toBeTypeOf('function')
    await redis.del(key)
  })

  it('is atomic under concurrency', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => reserveBudget(redis, key, { spentUsd: 0, limitUsd: RESERVE_USD.draft * 10, kind: 'draft' })))
    expect(results.filter(Boolean)).toHaveLength(10)
    await redis.del(key)
  })

  it('drops reservations of crashed runs after the TTL', async () => {
    const t0 = Date.now()
    expect(await reserveBudget(redis, key, { spentUsd: 0, limitUsd: RESERVE_USD.auto, kind: 'auto', now: t0 })).toBeTypeOf('function')
    expect(await reserveBudget(redis, key, { spentUsd: 0, limitUsd: RESERVE_USD.auto, kind: 'auto', now: t0 + 1000 })).toBeNull()
    expect(await reserveBudget(redis, key, { spentUsd: 0, limitUsd: RESERVE_USD.auto, kind: 'auto', now: t0 + RESERVE_TTL_MS + 1 })).toBeTypeOf('function')
    await redis.del(key)
  })

  it('reserves nothing without a budget', async () => {
    await redis.del(key)
    expect(await reserveBudget(redis, key, { spentUsd: 999, limitUsd: 0, kind: 'auto' })).toBeTypeOf('function')
    expect(await redis.exists(key)).toBe(0)
  })
})
