import { reportMessage } from '../services/monitoring'

// Logs go-live configuration gaps once at startup (and alerts in production).
export default defineNitroPlugin(() => {
  const cfg = useRuntimeConfig()
  const production = !import.meta.dev && process.env.NODE_ENV === 'production'
  const warnings = configWarnings({
    production,
    legal: cfg.public.legal,
    turnstileSiteKey: cfg.public.turnstileSiteKey,
    turnstileSecretKey: cfg.turnstile.secretKey,
    siteUrl: cfg.siteUrl,
    r2: cfg.r2,
    aiApiKey: cfg.ai.apiKey,
    vapidPublicKey: cfg.public.vapidPublicKey
  })
  for (const w of warnings) {
    useLogger().warn({ check: 'startup' }, w)
    if (production) reportMessage(w, 'warning', { alert: 'config' })
  }
})
