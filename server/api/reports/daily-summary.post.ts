import { runDailySummary, wibDay } from '../../services/ai/analyst'

const LABEL: Record<string, string> = {
  disabled: 'AI belum dikonfigurasi',
  budget: 'Budget AI bulan ini habis',
  empty: 'Belum ada aktivitas kemarin untuk diringkas',
  blocked: 'Ringkasan ditahan pengaman; coba lagi nanti',
  refused: 'AI menolak membuat ringkasan; coba lagi nanti',
  error: 'Gagal membuat ringkasan; coba lagi nanti'
}

// Manual "Buat ulang" for yesterday's summary: AI managers only, 3 per workspace per day (SEC-ANL-5).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'ai:manage')
  await enforceRateLimit(event, `analyst-regen:${user.workspaceId}`, 3, 86_400)
  const day = wibDay(new Date(), 1)
  const r = await runDailySummary(useServices(), { workspaceId: user.workspaceId, day, requestedBy: user.id, force: true })
  await audit(event, { action: 'ai.daily_summary_regenerated', workspaceId: user.workspaceId, userId: user.id, meta: { day, status: r.status } })
  if (r.status !== 'ok') throw createError({ statusCode: 422, statusMessage: LABEL[r.status] ?? 'Ringkasan tidak tersedia' })
  return { ok: true, day }
})
