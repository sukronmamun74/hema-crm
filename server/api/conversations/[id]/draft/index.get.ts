import { lastAiRun } from '../../../../services/ai/core'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:reply')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    await loadConversation(tx, user, id)
    return { draft: publicDraft(await lastAiRun(tx, id)) }
  })
})
