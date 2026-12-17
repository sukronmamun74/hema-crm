import { configureMonitoring, reportError } from '../services/monitoring'

// Sends unexpected server errors (5xx, not validation/auth errors) to Sentry/GlitchTip when
// NUXT_MONITORING_SENTRY_DSN is set. Only the error type, scrubbed message and stack leave.
export default defineNitroPlugin((nitroApp) => {
  const m = useRuntimeConfig().monitoring
  if (!configureMonitoring({ dsn: m.sentryDsn, environment: m.environment, release: m.release, service: 'app' })) return
  nitroApp.hooks.hook('error', (error, { event }) => {
    const status = (error as { statusCode?: number }).statusCode ?? 500
    if (status < 500) return
    reportError(error, { route: event?.path?.split('?')[0]?.replace(/[0-9a-f-]{36}/g, ':id') ?? 'unknown' })
  })
})
