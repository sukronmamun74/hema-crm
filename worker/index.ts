/**
 * BullMQ worker process entry (same image as the app, different command).
 * Queues (inbound, outbound, followup, ai, exports, analytics) are registered in Fase 2.
 * For now it connects to Valkey, logs readiness and shuts down cleanly on SIGTERM.
 */
import { Redis } from 'ioredis'
import pino from 'pino'

const log = pino({ base: { service: 'hema-crm-worker' } })
const url = process.env.NUXT_REDIS_URL

if (!url) {
  log.error('NUXT_REDIS_URL is not set; worker cannot start')
  process.exit(1)
}

const connection = new Redis(url, { maxRetriesPerRequest: null })

connection.on('ready', () => log.info('worker connected to valkey; no queues registered yet'))
connection.on('error', err => log.error({ err }, 'valkey connection error'))

async function shutdown(signal: string) {
  log.info({ signal }, 'worker shutting down')
  await connection.quit().catch(() => {})
  process.exit(0)
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
