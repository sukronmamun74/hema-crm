import { and, desc, eq, gt, isNull } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'team:view')
  const db = useDb()
  const members = await db.select({
    id: schema.users.id,
    name: schema.users.name,
    email: schema.users.email,
    role: schema.users.role,
    active: schema.users.active,
    twoFactorEnabled: schema.users.totpEnabledAt,
    lastLoginAt: schema.users.lastLoginAt,
    createdAt: schema.users.createdAt
  }).from(schema.users)
    .where(and(eq(schema.users.workspaceId, user.workspaceId), isNull(schema.users.deletedAt)))
    .orderBy(schema.users.createdAt)

  const invites = await db.select({
    id: schema.invites.id,
    email: schema.invites.email,
    role: schema.invites.role,
    expiresAt: schema.invites.expiresAt,
    createdAt: schema.invites.createdAt
  }).from(schema.invites)
    .where(and(
      eq(schema.invites.workspaceId, user.workspaceId),
      isNull(schema.invites.acceptedAt),
      isNull(schema.invites.revokedAt),
      gt(schema.invites.expiresAt, new Date())
    ))
    .orderBy(desc(schema.invites.createdAt))

  return {
    members: members.map(m => ({ ...m, twoFactorEnabled: !!m.twoFactorEnabled })),
    invites
  }
})
