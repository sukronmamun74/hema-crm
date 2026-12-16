const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

export default defineEventHandler((event) => {
  if (SAFE.has(event.method) || !event.path.startsWith('/api/') || CSRF_EXEMPT.test(event.path)) return
  const ok = isSameOriginRequest({
    origin: getHeader(event, 'origin'),
    secFetchSite: getHeader(event, 'sec-fetch-site'),
    host: getHeader(event, 'host'),
    forwardedHost: getHeader(event, 'x-forwarded-host')
  })
  if (!ok) throw createError({ statusCode: 403, statusMessage: 'Permintaan ditolak (origin tidak valid)' })
})
