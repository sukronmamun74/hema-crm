/**
 * Configuration problems that do not stop the app but must be fixed before go-live (litar Fase 4
 * notes). Pure, so it is unit tested; the plugin logs the result once at startup.
 */
export function configWarnings(cfg: {
  production: boolean
  legal: { company: string, address: string, email: string, whatsapp: string }
  turnstileSiteKey: string
  turnstileSecretKey: string
}): string[] {
  const out: string[] = []
  const missingLegal = Object.entries(cfg.legal).filter(([, v]) => !v?.trim()).map(([k]) => `NUXT_PUBLIC_LEGAL_${k.toUpperCase()}`)
  if (missingLegal.length) out.push(`Privacy policy / terms show placeholders: set ${missingLegal.join(', ')}`)
  const site = !!cfg.turnstileSiteKey.trim()
  const secret = !!cfg.turnstileSecretKey.trim()
  if (site !== secret) out.push('Turnstile keys must be set as a pair (NUXT_PUBLIC_TURNSTILE_SITE_KEY and NUXT_TURNSTILE_SECRET_KEY): forms will fail verification')
  else if (!site && cfg.production) out.push('Turnstile is not configured: the public lead form and chat widget are refused in production')
  return out
}
