import { quickReplySchema } from '#shared/schemas/inbox'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'pipeline:manage')
  const body = await readValidatedBody(event, quickReplySchema.parse)
  const [row] = await withWorkspace(user.workspaceId, tx => tx.insert(schema.quickReplies)
    .values({ workspaceId: user.workspaceId, ...body }).onConflictDoNothing().returning())
  if (!row) throw createError({ statusCode: 409, statusMessage: 'Shortcut sudah dipakai' })
  return row
})
