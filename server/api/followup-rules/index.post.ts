import { followupRuleSchema } from '#shared/schemas/crm'

// FR-FUP-01 (one step per rule in this phase).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'followup_rules:manage')
  const body = await readValidatedBody(event, followupRuleSchema.parse)
  const row = await withWorkspace(user.workspaceId, async (tx) => {
    await assertRuleRefs(tx, body)
    const [r] = await tx.insert(schema.followupRules).values({ ...body, templateId: body.templateId ?? null, workspaceId: user.workspaceId }).returning()
    return r!
  })
  await audit(event, { action: 'followup_rule.create', targetType: 'followup_rule', targetId: row.id })
  setResponseStatus(event, 201)
  return row
})
