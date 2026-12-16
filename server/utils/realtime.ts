import { EventEmitter } from 'node:events'
import type { Redis } from 'ioredis'
import { EVENTS_CHANNEL } from '../services/events'
import type { DomainEvent } from '../services/events'

// One Redis subscriber per app process, fanned out in memory to SSE connections.
const bus = new EventEmitter()
bus.setMaxListeners(500)
let subscriber: Redis | undefined

export function onDomainEvent(listener: (e: DomainEvent) => void) {
  if (!subscriber) {
    const redis = useRedis()
    if (!redis) throw createError({ statusCode: 503, statusMessage: 'Realtime tidak tersedia' })
    subscriber = redis.duplicate()
    subscriber.on('message', (_channel, raw) => {
      try {
        bus.emit('event', JSON.parse(raw) as DomainEvent)
      } catch { /* ignore malformed */ }
    })
    subscriber.on('error', err => useLogger().warn({ err: err.message }, 'realtime subscriber error'))
    void subscriber.subscribe(EVENTS_CHANNEL)
  }
  bus.on('event', listener)
  return () => bus.off('event', listener)
}

const connections = new Map<string, number>()
export const MAX_STREAMS_PER_USER = 5

export function acquireStream(userId: string) {
  const n = connections.get(userId) ?? 0
  if (n >= MAX_STREAMS_PER_USER) return false
  connections.set(userId, n + 1)
  return true
}

export function releaseStream(userId: string) {
  const n = (connections.get(userId) ?? 1) - 1
  if (n <= 0) connections.delete(userId)
  else connections.set(userId, n)
}
