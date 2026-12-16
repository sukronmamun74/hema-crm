import { templateSchema, templateVariableCount } from '#shared/schemas/inbox'

// Register a template already approved in WhatsApp Manager (sync via API comes later).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'channels:manage')
  const body = await readValidatedBody(event, templateSchema.parse)
  const [row] = await withWorkspace(user.workspaceId, tx => tx.insert(schema.messageTemplates)
    .values({ workspaceId: user.workspaceId, ...body, variableCount: templateVariableCount(body.body) })
    .onConflictDoNothing().returning())
  if (!row) throw createError({ statusCode: 409, statusMessage: 'Template dengan nama & bahasa ini sudah ada' })
  await audit(event, { action: 'template.created', targetType: 'template', targetId: row.id })
  return row
})
