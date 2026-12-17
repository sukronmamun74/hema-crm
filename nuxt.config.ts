// https://nuxt.com/docs/4.x/api/nuxt-config
export default defineNuxtConfig({

  modules: ['@nuxt/ui', '@nuxt/eslint', '@vueuse/nuxt', 'nuxt-auth-utils'],

  // Development-only routes. Not registered in production builds (SEC-DEV-1).
  $development: {
    nitro: {
      handlers: [{ route: '/api/dev/simulate', method: 'post', handler: '~~/server/dev/simulate.post.ts' }]
    }
  },

  devtools: { enabled: true },

  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'HEMA CRM'
    }
  },

  css: ['~/assets/css/main.css'],

  // Fonts are self-hosted from npm (@fontsource-variable/*) instead of fetched from
  // third-party CDNs at build time: reproducible builds and no external font requests.
  ui: { fonts: false },

  // Every secret comes from NUXT_* environment variables at runtime (see .env.example).
  // Nothing under `public` may ever hold a secret: it is shipped to the browser.
  runtimeConfig: {
    // Public base URL used in emailed links (NUXT_SITE_URL). Never derived from the Host header.
    siteUrl: '',
    databaseUrl: '',
    redisUrl: '',
    encryptionKey: '',
    // Local media folder, used only when R2 is not configured (development).
    mediaDir: '.data/media',
    // Session cookies are sealed by nuxt-auth-utils with a key derived from NUXT_APP_SECRET.
    session: {
      maxAge: 60 * 60 * 24 * 7,
      cookie: { sameSite: 'lax', secure: true, httpOnly: true }
    },
    meta: { appSecret: '', verifyToken: '', graphVersion: 'v23.0' },
    // allowedDomains: comma separated hosts AI drafts may link to (NUXT_AI_ALLOWED_DOMAINS).
    ai: { apiKey: '', model: 'claude-opus-5-5', monthlyBudgetUsd: 50, allowedDomains: '' },
    r2: { accountId: '', accessKeyId: '', secretAccessKey: '', bucket: '' },
    turnstile: { secretKey: '' },
    // Error reports to Sentry/GlitchTip (NUXT_MONITORING_SENTRY_DSN); empty = off.
    monitoring: { sentryDsn: '', environment: 'production', release: '' },
    // Public lead form (FR-LEAD-01 web form): allowed embedding origins, comma separated
    // (NUXT_LEAD_FORM_ORIGINS), and which workspace receives leads when there are several.
    leadForm: { origins: '', workspaceId: '' },
    public: {
      appName: 'HEMA CRM',
      // Web push (NUXT_PUBLIC_VAPID_PUBLIC_KEY). The private key is server/worker-only (SEC-PUSH-1).
      vapidPublicKey: '',
      turnstileSiteKey: '',
      // Shown on /privacy and /terms (NUXT_PUBLIC_LEGAL_*). Fill before going live.
      legal: { company: '', address: '', email: '', whatsapp: '' }
    }
  },
  compatibilityDate: '2026-12-01',

  nitro: {
    experimental: { tasks: true }
  },

  typescript: {
    strict: true
  },

  eslint: {
    config: { stylistic: { commaDangle: 'never', braceStyle: '1tbs' } }
  },

  // Icons are served from the installed @iconify-json/* sets, never from api.iconify.design.
  icon: {
    provider: 'server',
    fallbackToApi: false,
    clientBundle: { scan: true }
  }
})
