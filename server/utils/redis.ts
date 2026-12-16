import { Redis } from 'ioredis'

let redis: Redis | undefined

/** Shared Valkey/Redis connection. Returns undefined when NUXT_REDIS_URL is not set. */
export function useRedis() {
  const { redisUrl } = useRuntimeConfig()
  if (!redisUrl) return undefined
  redis ??= new Redis(redisUrl, {
    maxRetriesPerRequest: null, // required by BullMQ
    lazyConnect: true,
    connectTimeout: 5000
  })
  return redis
}
