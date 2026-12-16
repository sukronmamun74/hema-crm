import { lastAiRun } from '../../../../services/ai/core'
import { draftReply } from '../../../../services/ai/responder'

const MESSAGES: Record<string, string> = {
  disabled: 'AI belum dikonfigurasi',
  budget: 'Anggaran AI bulan ini sudah habis',
  skipped: 'Tidak ada pesan pelanggan yang perlu dibalas'
}

// "Buat draf AI" button: runs the Responder now, even outside assist mode.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:reply')
  await enforceRateLimit(event, `ai-draft:${user.id}`, 20, 60)
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  await withWorkspace(user.workspaceId, tx => loadConversation(tx, user, id))
  const r = await draftReply(useServices(), { workspaceId: user.workspaceId, conversationId: id, requestedBy: user.id, force: true })
  if (MESSAGES[r.status]) throw createError({ statusCode: 409, statusMessage: MESSAGES[r.status] })
  return withWorkspace(user.workspaceId, async tx => ({ draft: publicDraft(await lastAiRun(tx, id)) }))
})
