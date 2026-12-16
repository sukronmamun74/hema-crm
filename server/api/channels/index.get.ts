import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  const rows = await useDb().select().from(schema.channels).where(eq(schema.channels.workspaceId, user.workspaceId)).orderBy(schema.channels.createdAt)
  return rows.map(publicChannel)
})
