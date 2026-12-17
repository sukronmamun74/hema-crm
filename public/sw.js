// HEMA CRM service worker: web push only (security.md §17 SEC-PUSH-7).
// No fetch handler, no caching: API responses and pages are never stored here.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

// Only same-origin relative paths may be opened from a notification.
function safePath(url) {
  return typeof url === 'string' && /^\/(?!\/)[\w\-/]*$/.test(url) ? url : '/'
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' ? data.title.slice(0, 80) : 'HEMA CRM'
  const body = typeof data.body === 'string' ? data.body.slice(0, 200) : ''
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag: typeof data.tag === 'string' ? data.tag.slice(0, 100) : undefined,
    data: { url: safePath(data.url) },
    icon: '/favicon.ico'
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = safePath(event.notification.data && event.notification.data.url)
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
        await c.focus()
        if ('navigate' in c) await c.navigate(path)
        return
      }
    }
    await self.clients.openWindow(path)
  })())
})
