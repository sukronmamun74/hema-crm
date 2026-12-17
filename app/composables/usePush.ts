// Browser push for this device (Fase 5). The subscription is bound to the current login session.
function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, c => c.charCodeAt(0))
}

export function usePush() {
  const config = useRuntimeConfig()
  const supported = ref(false)
  const enabled = ref(false)
  const permission = ref<NotificationPermission>('default')
  const configured = computed(() => !!config.public.vapidPublicKey)

  async function registration() {
    return navigator.serviceWorker.register('/sw.js', { scope: '/' })
  }

  async function refresh() {
    supported.value = import.meta.client && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
    if (!supported.value) return
    permission.value = Notification.permission
    const reg = await navigator.serviceWorker.getRegistration('/')
    enabled.value = !!(await reg?.pushManager.getSubscription())
  }

  async function enable() {
    if (!supported.value || !configured.value) return
    permission.value = await Notification.requestPermission()
    if (permission.value !== 'granted') return
    const reg = await registration()
    await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: b64ToBytes(config.public.vapidPublicKey as string)
    })
    const json = sub.toJSON()
    await $fetch('/api/push/subscription', { method: 'POST', body: { endpoint: json.endpoint, keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth } } })
    enabled.value = true
  }

  async function disable() {
    const reg = await navigator.serviceWorker.getRegistration('/')
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await $fetch('/api/push/subscription', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {})
      await sub.unsubscribe().catch(() => {})
    }
    enabled.value = false
  }

  onMounted(() => void refresh())
  return { supported, enabled, permission, configured, enable, disable }
}

/** On logout: drop this browser's push subscription (best effort, no server call needed). */
export async function unsubscribeThisBrowser() {
  if (!import.meta.client || !('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.getRegistration('/').catch(() => undefined)
  const sub = await reg?.pushManager.getSubscription().catch(() => null)
  await sub?.unsubscribe().catch(() => {})
}
