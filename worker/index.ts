/**
 * BullMQ worker process (same image as the app, different command).
 * Queues: inbound (webhook items), outbound (sending + simulator statuses), followup (delayed tasks),
 * ai (drafts, auto replies, lead scoring), maintenance (metrics refresh), export (CSV/XLSX files).
 * Connects to Postgres as the app role (hema_app) so RLS applies here too (SEC-WH-8).
 */
import { purgePushSubscriptions, runPush } from '../server/services/push'
import type { PushJob } from '../server/services/push'
import { expireImports, failImport, runImport } from '../server/services/import'
import { dispatchWebhooks, purgeWebhookDeliveries } from '../server/services/webhooks'
import { Worker } from 'bullmq'
import { drizzle } from 'drizzle-orm/postgres-js'
import { Redis } from 'ioredis'
import pino from 'pino'
import postgres from 'postgres'
import * as schema from '../server/db/schema'
import { REDACT_PATHS } from '../server/utils/logger'
import { storageConfig } from '../server/services/config'
import type { ServiceCtx } from '../server/services/context'
import { runFollowupTask } from '../server/services/followup'
import { processInboundEvent } from '../server/services/inbound'
import { applySimulatedStatus, deliverOutbound } from '../server/services/outbound'
import { QUEUE, METRICS_REFRESH_MS, getQueue } from '../server/services/queues'
import type { AiJob, ExportJob, ImportJob, FollowupJob, InboundJob, OutboundJob, SimStatusJob } from '../server/services/queues'
import { sql } from 'drizzle-orm'
import { purgeRetention } from '../server/services/retention'
import { expireExports, runExport } from '../server/services/export'
import { runAiJob } from '../server/services/ai/jobs'
import { queueDailySummaries } from '../server/services/ai/analyst'
import { configureMonitoring, heartbeat, reportError } from '../server/services/monitoring'

const log = pino({ base: { service: 'hema-crm-worker' }, redact: { paths: REDACT_PATHS, censor: '[redacted]' } })
const env = process.env
for (const k of ['NUXT_REDIS_URL', 'NUXT_DATABASE_URL', 'NUXT_ENCRYPTION_KEY'] as const) {
  if (!env[k]) {
    log.error(`${k} is not set; worker cannot start`)
    process.exit(1)
  }
}

configureMonitoring({ dsn: env.NUXT_MONITORING_SENTRY_DSN, environment: env.NUXT_MONITORING_ENVIRONMENT, release: env.NUXT_MONITORING_RELEASE, service: 'worker' })

// VAPID private key lives only in the server and worker env (SEC-PUSH-1).
const pushConfig = env.NUXT_VAPID_PRIVATE_KEY && env.NUXT_PUBLIC_VAPID_PUBLIC_KEY
  ? { publicKey: env.NUXT_PUBLIC_VAPID_PUBLIC_KEY, privateKey: env.NUXT_VAPID_PRIVATE_KEY, subject: env.NUXT_VAPID_SUBJECT || 'mailto:admin@example.com' }
  : null
// The app's own host is never a valid webhook target (SEC-OWH-2).
const appHosts = [env.NUXT_SITE_URL ? new URL(env.NUXT_SITE_URL).hostname : ''].filter(Boolean)
const redis = new Redis(env.NUXT_REDIS_URL!, { maxRetriesPerRequest: null })
const sqlClient = postgres(env.NUXT_DATABASE_URL!, { max: 5, idle_timeout: 30, connect_timeout: 5 })
const ctx: ServiceCtx = {
  db: drizzle(sqlClient, { schema }),
  redis,
  log,
  config: {
    encryptionKey: env.NUXT_ENCRYPTION_KEY!,
    graphVersion: env.NUXT_META_GRAPH_VERSION || 'v23.0',
    production: env.NODE_ENV === 'production',
    storage: storageConfig({
      accountId: env.NUXT_R2_ACCOUNT_ID, accessKeyId: env.NUXT_R2_ACCESS_KEY_ID, secretAccessKey: env.NUXT_R2_SECRET_ACCESS_KEY, bucket: env.NUXT_R2_BUCKET
    }, env.NUXT_MEDIA_DIR || '.data/media'),
    ai: {
      apiKey: env.NUXT_AI_API_KEY || '',
      model: env.NUXT_AI_MODEL || 'claude-opus-5-5',
      monthlyBudgetUsd: Number(env.NUXT_AI_MONTHLY_BUDGET_USD) || 50,
      allowedDomains: (env.NUXT_AI_ALLOWED_DOMAINS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    }
  }
}

const workers = [
  new Worker<InboundJob>(QUEUE.inbound, job => processInboundEvent(ctx, job.data.eventId), { connection: redis.duplicate(), concurrency: 5 }),
  new Worker<OutboundJob | SimStatusJob>(QUEUE.outbound, async (job) => {
    if (job.name === 'sim-status') return applySimulatedStatus(ctx, job.data as SimStatusJob)
    const last = job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
    return deliverOutbound(ctx, job.data as OutboundJob, last)
  }, { connection: redis.duplicate(), concurrency: 5, limiter: { max: 60, duration: 1000 } }),
  new Worker<FollowupJob>(QUEUE.followup, job => runFollowupTask(ctx, job.data), { connection: redis.duplicate(), concurrency: 2 }),
  new Worker<AiJob>(QUEUE.ai, job => runAiJob(ctx, job.data), { connection: redis.duplicate(), concurrency: 3 }),
  // FR-RPT-15: mv_daily_metrics refresh (owner-run function; the app role can't refresh directly).
  new Worker(QUEUE.maintenance, async (job) => {
    if (job.name === 'refresh-metrics') await ctx.db.execute(sql`select refresh_daily_metrics()`)
    if (job.name === 'expire-exports') {
      await expireExports(ctx)
      await expireImports(ctx)
    }
    if (job.name === 'purge-retention') {
      await purgeRetention(ctx)
      await purgeWebhookDeliveries(ctx)
      await purgePushSubscriptions(ctx)
    }
    // Uptime Kuma push monitor: no ping for a few minutes means the worker or Valkey is down.
    // FR-RPT-14: Analyst Agent summaries, one AI job per workspace.
    if (job.name === 'daily-summary') await queueDailySummaries(ctx)
    if (job.name === 'heartbeat') await heartbeat(env.NUXT_MONITORING_WORKER_HEARTBEAT_URL)
  }, { connection: redis.duplicate(), concurrency: 1 }),
  new Worker<ExportJob>(QUEUE.export, job => runExport(ctx, job.data), { connection: redis.duplicate(), concurrency: 1 }),
  new Worker<PushJob>(QUEUE.push, job => runPush(ctx, pushConfig, job.data), { connection: redis.duplicate(), concurrency: 2 }),
  new Worker<ImportJob>(QUEUE.import, async (job) => {
    try {
      return await runImport(ctx, job.data)
    } catch (err) {
      // Last attempt: free the workspace for the next import and drop the uploaded file (litar L-IMP-2).
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) await failImport(ctx, job.data).catch(() => {})
      throw err
    }
  }, { connection: redis.duplicate(), concurrency: 1 }),
  // Own queue: slow receivers (10 s timeout) must not hold up maintenance jobs.
  new Worker(QUEUE.webhook, () => dispatchWebhooks(ctx, appHosts), { connection: redis.duplicate(), concurrency: 1 })
]

// One scheduler entry across all worker replicas (BullMQ upserts by id).
const maintenance = getQueue(redis, QUEUE.maintenance)
await maintenance.upsertJobScheduler('refresh-metrics', { every: METRICS_REFRESH_MS }, { name: 'refresh-metrics' })
await maintenance.upsertJobScheduler('expire-exports', { every: 10 * 60_000 }, { name: 'expire-exports' })
// Daily at 03:17 WIB.
await maintenance.upsertJobScheduler('heartbeat', { every: 60_000 }, { name: 'heartbeat', opts: { removeOnComplete: true, removeOnFail: 10 } })
await maintenance.upsertJobScheduler('daily-summary', { pattern: '0 7 * * *', tz: 'Asia/Jakarta' }, { name: 'daily-summary' })
await getQueue(redis, QUEUE.webhook).upsertJobScheduler('dispatch-webhooks', { every: 15_000 }, { name: 'dispatch-webhooks', opts: { removeOnComplete: true, removeOnFail: 50 } })
await maintenance.upsertJobScheduler('purge-retention', { pattern: '17 3 * * *', tz: 'Asia/Jakarta' }, { name: 'purge-retention' })

for (const w of workers) {
  w.on('failed', (job, err) => {
    log.warn({ queue: w.name, jobId: job?.id, attempts: job?.attemptsMade, err: err.message }, 'job failed')
    // Report only when retries are used up: a transient Meta/API error is not an incident.
    if (!job || job.attemptsMade >= (job.opts.attempts ?? 1)) reportError(err, { queue: w.name, job: job?.name ?? 'unknown' })
  })
  w.on('error', (err) => {
    log.error({ queue: w.name, err: err.message }, 'worker error')
    reportError(err, { queue: w.name, kind: 'worker' })
  })
}
log.info({ queues: workers.map(w => w.name), storage: ctx.config.storage.r2 ? 'r2' : 'local', ai: ctx.config.ai.apiKey ? 'on' : 'off' }, 'worker started')

async function shutdown(signal: string) {
  log.info({ signal }, 'worker shutting down')
  await Promise.allSettled(workers.map(w => w.close()))
  await redis.quit().catch(() => {})
  await sqlClient.end({ timeout: 5 }).catch(() => {})
  process.exit(0)
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
