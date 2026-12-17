// Realtime inbox updates over SSE (FR-INBOX-02) with a 15 s polling fallback.
// Events contain IDs only; listeners refetch what they need through the API.
export interface RealtimeEvent {
  type: 'message.created' | 'message.status' | 'conversation.updated' | 'lead.updated' | 'followup.updated' | 'ai.draft' | 'ai.budget' | 'booking.updated' | 'poll'
  conversationId?: string
  messageId?: string
  leadId?: string
}

const listeners = new Set<(e: RealtimeEvent) => void>()
let source: EventSource | null = null
let pollTimer: ReturnType<typeof setInterval> | null = null
let retry = 0
const connected = ref(false)

function emit(e: RealtimeEvent) {
  for (const l of listeners) l(e)
}

function startPolling() {
  if (pollTimer) return
  pollTimer = setInterval(() => emit({ type: 'poll' }), 15_000)
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

function connect() {
  if (source || import.meta.server) return
  source = new EventSource('/api/stream')
  const types: RealtimeEvent['type'][] = ['message.created', 'message.status', 'conversation.updated', 'lead.updated', 'followup.updated', 'ai.draft', 'ai.budget', 'booking.updated']
  for (const t of types) {
    source.addEventListener(t, (ev) => {
      try {
        emit(JSON.parse((ev as MessageEvent).data) as RealtimeEvent)
      } catch { /* ignore */ }
    })
  }
  source.onopen = () => {
    connected.value = true
    retry = 0
    stopPolling()
  }
  source.onerror = () => {
    connected.value = false
    source?.close()
    source = null
    startPolling()
    if (listeners.size) setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry++))
  }
}

export function useRealtime(listener?: (e: RealtimeEvent) => void) {
  onMounted(() => {
    if (listener) listeners.add(listener)
    connect()
  })
  onBeforeUnmount(() => {
    if (listener) listeners.delete(listener)
    if (!listeners.size) {
      source?.close()
      source = null
      stopPolling()
      connected.value = false
    }
  })
  return { connected }
}
