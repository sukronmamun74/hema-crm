import { and, asc, eq, inArray, isNull } from 'drizzle-orm'

// Minimal member list for assign pickers (names only, no emails).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:view')
  return useDb().select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
    .from(schema.users)
    .where(and(
      eq(schema.users.workspaceId, user.workspaceId), eq(schema.users.active, true), isNull(schema.users.deletedAt),
      inArray(schema.users.role, ['owner', 'admin', 'supervisor', 'agent'])
    ))
    .orderBy(asc(schema.users.name))
})
