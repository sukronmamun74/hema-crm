import type { ServiceCtx } from '../services/context'
import { storageConfig } from '../services/config'

let ctx: ServiceCtx | undefined

/** Service context for API handlers (same shape the worker builds from env). */
export function useServices(): ServiceCtx {
  if (ctx) return ctx
  const cfg = useRuntimeConfig()
  const redis = useRedis()
  if (!redis) throw createError({ statusCode: 503, statusMessage: 'Antrian belum dikonfigurasi' })
  if (!cfg.encryptionKey) throw createError({ statusCode: 500, statusMessage: 'NUXT_ENCRYPTION_KEY is not configured' })
  ctx = {
    db: useDb(),
    redis,
    log: useLogger(),
    config: {
      encryptionKey: cfg.encryptionKey,
      graphVersion: cfg.meta.graphVersion,
      production: !import.meta.dev && process.env.NODE_ENV === 'production',
      storage: storageConfig(cfg.r2, cfg.mediaDir),
      ai: { apiKey: cfg.ai.apiKey, model: cfg.ai.model, monthlyBudgetUsd: Number(cfg.ai.monthlyBudgetUsd) || 0, allowedDomains: splitList(cfg.ai.allowedDomains) }
    }
  }
  return ctx
}

function splitList(v: unknown) {
  return String(v ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
}
