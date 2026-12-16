import { and, eq } from 'drizzle-orm'
import { GraphError, testConnection } from '../../../services/whatsapp/graph'
import { testPage } from '../../../services/meta/graph'

// "Tes koneksi" (FR-CHAN-01). Only a generic result goes back to the client (SEC-CHAN-2).
export default defineEventHandler(async (event) => {
  const { user } = requireChannelAdmin(event)
  await enforceRateLimit(event, `channel-test:${user.id}`, 10, 60)
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const db = useDb()
  const [ch] = await db.select().from(schema.channels).where(and(eq(schema.channels.id, id), eq(schema.channels.workspaceId, user.workspaceId))).limit(1)
  if (!ch) throw createError({ statusCode: 404, statusMessage: 'Kanal tidak ditemukan' })
  if (ch.config.simulated) return { ok: true, displayPhone: ch.config.displayPhone ?? null, simulated: true }
  if (ch.type === 'webchat') return { ok: true, displayPhone: null }
  if (!ch.accessTokenEnc) return { ok: false, message: 'Token belum diisi' }

  const cfg = useRuntimeConfig()
  try {
    const token = decryptString(ch.accessTokenEnc, cfg.encryptionKey)
    const r = ch.type === 'whatsapp'
      ? await testConnection(token, cfg.meta.graphVersion, ch.externalId)
      : { displayPhone: (await testPage(token, cfg.meta.graphVersion, ch.config.pageId ?? '')).name }
    await db.update(schema.channels).set({
      lastCheckedAt: new Date(), lastError: null, status: ch.status === 'error' ? 'active' : ch.status,
      config: { ...ch.config, displayPhone: r.displayPhone ?? ch.config.displayPhone }
    }).where(eq(schema.channels.id, ch.id))
    return { ok: true, displayPhone: r.displayPhone }
  } catch (err) {
    const code = err instanceof GraphError ? `${err.status}:${err.code}` : 'error'
    useLogger().warn({ channelId: ch.id, code }, 'channel test failed')
    await db.update(schema.channels).set({ lastCheckedAt: new Date(), lastError: code, status: 'error' }).where(eq(schema.channels.id, ch.id))
    return { ok: false, message: err instanceof GraphError && (err.status === 401 || err.status === 403) ? 'Token ditolak Meta. Periksa token dan izinnya.' : 'Tidak bisa terhubung ke WhatsApp. Coba lagi nanti.' }
  }
})
