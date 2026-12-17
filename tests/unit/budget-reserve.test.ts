import Redis from 'ioredis'
import { afterAll, describe, expect, it } from 'vitest'
import { RESERVE_TTL_MS, reserveBudget } from '../../server/services/ai/core'

// Needs a real Valkey/Redis (the reservation is a Lua script); skipped when none is configured.
const url = process.env.NUXT_REDIS_URL
const d = url ? describe : describe.skip

d('AI budget reservation', () => {
  const redis = new Redis(url ?? '', { lazyConnect: true, maxRetriesPerRequest: 1 })
  const key = `test:ai:reserved:${crypto.randomUUID()}`
  afterAll(async () => {
    await redis.del(key)
    redis.disconnect()
  })

  it('refuses once spent + in-flight reservations would pass the limit', async () => {
    // $1 budget, $0.75 spent → room for two $0.10 drafts, not three.
    const a = await reserveBudget(redis, key, { spentUsd: 0.75, limitUsd: 1, kind: 'draft' })
    const b = await reserveBudget(redis, key, { spentUsd: 0.75, limitUsd: 1, kind: 'draft' })
    const c = await reserveBudget(redis, key, { spentUsd: 0.75, limitUsd: 1, kind: 'draft' })
    expect(a).toBeTypeOf('function')
    expect(b).toBeTypeOf('function')
    expect(c).toBeNull()
    await a!()
    await a!() // releasing twice is harmless
    expect(await reserveBudget(redis, key, { spentUsd: 0.75, limitUsd: 1, kind: 'draft' })).toBeTypeOf('function')
    await redis.del(key)
  })

  it('is atomic under concurrency', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => reserveBudget(redis, key, { spentUsd: 0, limitUsd: 1, kind: 'draft' })))
    expect(results.filter(Boolean)).toHaveLength(10)
    await redis.del(key)
  })

  it('drops reservations of crashed runs after the TTL', async () => {
    const t0 = Date.now()
    expect(await reserveBudget(redis, key, { spentUsd: 0, limitUsd: 0.4, kind: 'auto', now: t0 })).toBeTypeOf('function')
    expect(await reserveBudget(redis, key, { spentUsd: 0, limitUsd: 0.4, kind: 'auto', now: t0 + 1000 })).toBeNull()
    expect(await reserveBudget(redis, key, { spentUsd: 0, limitUsd: 0.4, kind: 'auto', now: t0 + RESERVE_TTL_MS + 1 })).toBeTypeOf('function')
    await redis.del(key)
  })

  it('reserves nothing without a budget', async () => {
    expect(await reserveBudget(redis, key, { spentUsd: 999, limitUsd: 0, kind: 'auto' })).toBeTypeOf('function')
    expect(await redis.exists(key)).toBe(0)
  })
})
