import { useSql } from '../db'

type CheckState = 'ok' | 'error' | 'skipped'

async function withTimeout<T>(p: Promise<T>, ms = 2000): Promise<T> {
  return await Promise.race([
    p,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ])
}

// Public liveness/readiness probe. It reports only ok/error/skipped per dependency,
// never error messages, hosts or versions (security.md §5: no internals in responses).
export default defineEventHandler(async (event) => {
  const checks: Record<'app' | 'database' | 'redis', CheckState> = {
    app: 'ok',
    database: 'skipped',
    redis: 'skipped'
  }

  const sql = useSql()
  if (sql) {
    try {
      await withTimeout(sql`select 1`)
      checks.database = 'ok'
    } catch (err) {
      checks.database = 'error'
      useLogger().warn({ err }, 'health: database check failed')
    }
  }

  const redis = useRedis()
  if (redis) {
    try {
      if (redis.status === 'wait') await withTimeout(redis.connect())
      await withTimeout(redis.ping())
      checks.redis = 'ok'
    } catch (err) {
      checks.redis = 'error'
      useLogger().warn({ err }, 'health: redis check failed')
    }
  }

  const healthy = !Object.values(checks).includes('error')
  setResponseStatus(event, healthy ? 200 : 503)
  setHeader(event, 'Cache-Control', 'no-store')
  return { status: healthy ? 'ok' : 'degraded', checks }
})
