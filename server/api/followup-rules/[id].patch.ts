import { eq } from 'drizzle-orm'
import { followupRuleUpdateSchema } from '#shared/schemas/crm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'followup_rules:manage')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, followupRuleUpdateSchema.parse)
  const row = await withWorkspace(user.workspaceId, async (tx) => {
    await assertRuleRefs(tx, body)
    const [r] = await tx.update(schema.followupRules).set({ ...body, updatedAt: new Date() }).where(eq(schema.followupRules.id, id)).returning()
    if (!r) throw createError({ statusCode: 404, statusMessage: 'Aturan tidak ditemukan' })
    return r
  })
  await audit(event, { action: 'followup_rule.update', targetType: 'followup_rule', targetId: id, meta: { fields: Object.keys(body) } })
  return row
})
