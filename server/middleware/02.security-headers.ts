// Baseline security headers (security.md §8). HSTS is also set at Cloudflare.
// A nonce-based Content-Security-Policy for SSR pages is added in Fase 1 (roadmap 1.7)
// together with Turnstile; until then a strict policy without inline scripts would break
// Nuxt hydration, so only the non-script directives are enforced here.
export default defineEventHandler((event) => {
  setHeaders(event, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': 'frame-ancestors \'none\'; base-uri \'self\'; form-action \'self\'; object-src \'none\''
  })
  if (!import.meta.dev) {
    setHeader(event, 'Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
})
