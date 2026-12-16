import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'team:manage')
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().uuid() }).parse)
  const [row] = await useDb().update(schema.invites).set({ revokedAt: new Date() })
    .where(and(eq(schema.invites.id, id), eq(schema.invites.workspaceId, user.workspaceId), isNull(schema.invites.acceptedAt)))
    .returning({ id: schema.invites.id })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Undangan tidak ditemukan' })
  await audit(event, { action: 'team.invite_revoked', targetType: 'invite', targetId: id })
  return { ok: true }
})
