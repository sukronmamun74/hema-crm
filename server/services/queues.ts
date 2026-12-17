import { Queue } from 'bullmq'
import type { Redis } from 'ioredis'

export const QUEUE = { inbound: 'inbound', outbound: 'outbound', followup: 'followup', ai: 'ai', maintenance: 'maintenance', export: 'export', webhook: 'webhook', import: 'import', push: 'push' } as const
export type QueueName = typeof QUEUE[keyof typeof QUEUE]

// Jobs carry only IDs; the worker re-reads current state from the DB (SEC-FUP-1).
export interface InboundJob { eventId: string }
export interface OutboundJob { messageId: string, workspaceId: string }
export interface SimStatusJob { messageId: string, workspaceId: string, status: 'delivered' | 'read' }
export interface FollowupJob { taskId: string, workspaceId: string }
export type AiJob
  = | { kind: 'draft', workspaceId: string, conversationId: string, channelType?: string }
    | { kind: 'intake', workspaceId: string, leadId: string }
    | { kind: 'analyst', workspaceId: string, day: string }

export interface ExportJob { exportId: string, workspaceId: string }
export interface ImportJob { importId: string, workspaceId: string }

export const OUTBOUND_ATTEMPTS = 3
export const METRICS_REFRESH_MS = 15 * 60_000

const queues = new Map<string, Queue>()

export function getQueue(connection: Redis, name: QueueName): Queue {
  let q = queues.get(name)
  if (!q) {
    q = new Queue(name, {
      connection,
      defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000 }
    })
    queues.set(name, q)
  }
  return q
}
