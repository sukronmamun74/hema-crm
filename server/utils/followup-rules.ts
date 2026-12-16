import { and, eq } from 'drizzle-orm'

/** Stage must be an open stage and the template (if any) must exist in this workspace (RLS). */
export async function assertRuleRefs(tx: Tx, body: { triggerStageId?: string, templateId?: string | null, extraSteps?: { templateId?: string | null }[] }) {
  if (body.triggerStageId) {
    const [s] = await tx.select({ id: schema.stages.id }).from(schema.stages)
      .where(and(eq(schema.stages.id, body.triggerStageId), eq(schema.stages.kind, 'open'))).limit(1)
    if (!s) throw createError({ statusCode: 422, statusMessage: 'Tahap pemicu harus tahap yang masih terbuka' })
  }
  const templateIds = [body.templateId, ...(body.extraSteps ?? []).map(s => s.templateId)].filter((v): v is string => !!v)
  for (const templateId of new Set(templateIds)) {
    const [t] = await tx.select({ id: schema.messageTemplates.id }).from(schema.messageTemplates).where(eq(schema.messageTemplates.id, templateId)).limit(1)
    if (!t) throw createError({ statusCode: 422, statusMessage: 'Template tidak ditemukan' })
  }
}
