import { asc, eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:view')
  return withWorkspace(user.workspaceId, tx => tx.select({
    id: schema.followupRules.id, name: schema.followupRules.name, triggerStageId: schema.followupRules.triggerStageId,
    stageName: schema.stages.name, delayMinutes: schema.followupRules.delayMinutes, message: schema.followupRules.message,
    templateId: schema.followupRules.templateId, aiPersonal: schema.followupRules.aiPersonal,
    extraSteps: schema.followupRules.extraSteps, active: schema.followupRules.active
  }).from(schema.followupRules)
    .innerJoin(schema.stages, eq(schema.stages.id, schema.followupRules.triggerStageId))
    .orderBy(asc(schema.stages.position), asc(schema.followupRules.delayMinutes)))
})
