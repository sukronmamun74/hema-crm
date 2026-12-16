import { scoreLead } from '../../../services/ai/intake'

const MESSAGES: Record<string, string> = {
  disabled: 'AI belum dikonfigurasi',
  budget: 'Anggaran AI bulan ini sudah habis',
  skipped: 'Belum ada percakapan untuk dinilai',
  error: 'AI gagal menilai lead. Coba lagi nanti.',
  refused: 'AI menolak menilai lead ini'
}

// "Skor ulang dengan AI" (FR-AI-02): replaces a manual score only on explicit request.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:edit')
  await enforceRateLimit(event, `ai-score:${user.id}`, 20, 60)
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  await withWorkspace(user.workspaceId, tx => loadLead(tx, user, id))
  const r = await scoreLead(useServices(), { workspaceId: user.workspaceId, leadId: id, requestedBy: user.id })
  if (MESSAGES[r.status]) throw createError({ statusCode: 409, statusMessage: MESSAGES[r.status] })
  return { ok: true }
})
