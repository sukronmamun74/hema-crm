import { and, count, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { memberUpdateSchema } from '#shared/schemas/auth'
import { assignableRoles } from '#shared/utils/permissions'

// Change a member's role or (de)activate them. Rules:
// - nobody changes their own role/status (prevents self-lockout and self-promotion)
// - admins cannot modify owners or grant owner
// - the workspace always keeps at least one active owner
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'team:manage')
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().uuid() }).parse)
  const body = await readValidatedBody(event, memberUpdateSchema.parse)
  if (id === user.id) throw createError({ statusCode: 400, statusMessage: 'Kamu tidak bisa mengubah akunmu sendiri di sini' })

  const db = useDb()
  const [target] = await db.select().from(schema.users)
    .where(and(eq(schema.users.id, id), eq(schema.users.workspaceId, user.workspaceId), isNull(schema.users.deletedAt))).limit(1)
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Anggota tidak ditemukan' })

  const allowed = assignableRoles(user.role)
  if (!allowed.includes(target.role) || (body.role && !allowed.includes(body.role))) {
    throw createError({ statusCode: 403, statusMessage: 'Kamu tidak punya akses untuk mengubah anggota ini' })
  }

  const losesOwner = target.role === 'owner' && ((body.role && body.role !== 'owner') || body.active === false)
  if (losesOwner) {
    const [{ n }] = await db.select({ n: count() }).from(schema.users).where(and(
      eq(schema.users.workspaceId, user.workspaceId), eq(schema.users.role, 'owner'), eq(schema.users.active, true), isNull(schema.users.deletedAt)
    )) as [{ n: number }]
    if (n <= 1) throw createError({ statusCode: 400, statusMessage: 'Harus ada minimal satu owner aktif' })
  }

  await db.update(schema.users).set({
    ...(body.role ? { role: body.role } : {}),
    ...(body.active !== undefined ? { active: body.active } : {})
  }).where(eq(schema.users.id, id))
  if (body.active === false) await revokeAllSessions(id)

  await audit(event, {
    action: body.active === false ? 'team.member_deactivated' : body.active === true ? 'team.member_activated' : 'team.role_changed',
    targetType: 'user',
    targetId: id,
    meta: { from: target.role, to: body.role ?? target.role, active: body.active ?? target.active }
  })
  return { ok: true }
})
