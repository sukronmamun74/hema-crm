import { asc } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:reply')
  return withWorkspace(user.workspaceId, tx => tx.select().from(schema.quickReplies).orderBy(asc(schema.quickReplies.shortcut)))
})
