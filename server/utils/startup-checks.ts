/**
 * Configuration problems that do not stop the app but must be fixed before go-live (litar Fase 4
 * notes). Pure, so it is unit tested; the plugin logs the result once at startup.
 */
export function configWarnings(cfg: {
  production: boolean
  legal: { company: string, address: string, email: string, whatsapp: string }
  turnstileSiteKey: string
  turnstileSecretKey: string
  /** Optional so older callers/tests keep working; the plugin always passes them. */
  siteUrl?: string
  r2?: { accountId: string, accessKeyId: string, secretAccessKey: string, bucket: string }
  aiApiKey?: string
  vapidPublicKey?: string
}): string[] {
  const out: string[] = []
  const missingLegal = Object.entries(cfg.legal).filter(([, v]) => !v?.trim()).map(([k]) => `NUXT_PUBLIC_LEGAL_${k.toUpperCase()}`)
  if (missingLegal.length) out.push(`Privacy policy / terms show placeholders: set ${missingLegal.join(', ')}`)
  const site = !!cfg.turnstileSiteKey.trim()
  const secret = !!cfg.turnstileSecretKey.trim()
  if (site !== secret) out.push('Turnstile keys must be set as a pair (NUXT_PUBLIC_TURNSTILE_SITE_KEY and NUXT_TURNSTILE_SECRET_KEY): forms will fail verification')
  else if (!site && cfg.production) out.push('Turnstile is not configured: the public lead form and chat widget are refused in production')
  if (cfg.production && cfg.siteUrl !== undefined && !/^https:\/\/[^/]+/.test(cfg.siteUrl.trim())) {
    out.push('NUXT_SITE_URL must be the public https URL (invite/reset links, webhook own-domain block)')
  }
  if (cfg.r2) {
    const set = Object.values(cfg.r2).filter(v => v?.trim()).length
    if (set > 0 && set < 4) out.push('Cloudflare R2 is half configured: set all four NUXT_R2_* values')
    else if (!set && cfg.production) out.push('Cloudflare R2 is not configured: media, exports and contact imports fail in the read-only production container')
  }
  if (cfg.production && cfg.aiApiKey !== undefined && !cfg.aiApiKey.trim()) out.push('NUXT_AI_API_KEY is empty: AI drafts, auto replies and daily summaries are off')
  if (cfg.production && cfg.vapidPublicKey !== undefined && !cfg.vapidPublicKey.trim()) out.push('NUXT_PUBLIC_VAPID_PUBLIC_KEY is empty: browser notifications are off')
  return out
}
