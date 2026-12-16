import { aiAvailability } from '../../services/ai/core'

// AI availability for the UI (FR-AI-10). Spend figures only for those who manage AI.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  const a = await withWorkspace(user.workspaceId, tx => aiAvailability(tx, useServices().config.ai))
  return can(user.role, 'ai:manage')
    ? { state: a.state, spentUsd: a.spentUsd, budgetUsd: a.budgetUsd, model: useServices().config.ai.model }
    : { state: a.state }
})
