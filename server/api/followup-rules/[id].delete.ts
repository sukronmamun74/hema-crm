import { eq } from 'drizzle-orm'

// Deleting a rule keeps its tasks (rule_id is set null); scheduled ones still run.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'followup_rules:manage')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const deleted = await withWorkspace(user.workspaceId, tx => tx.delete(schema.followupRules).where(eq(schema.followupRules.id, id)).returning({ id: schema.followupRules.id }))
  if (!deleted.length) throw createError({ statusCode: 404, statusMessage: 'Aturan tidak ditemukan' })
  await audit(event, { action: 'followup_rule.delete', targetType: 'followup_rule', targetId: id })
  return { ok: true }
})
