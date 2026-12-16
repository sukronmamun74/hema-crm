import { and, eq } from 'drizzle-orm'
import { conversationUpdateSchema } from '#shared/schemas/inbox'
import { publish } from '../../services/events'

// FR-INBOX-07/08/11: assign, change mode, close/reopen.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:reply')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, conversationUpdateSchema.parse)

  // Agents may only take an unassigned conversation for themselves; reassigning needs inbox:assign.
  if (body.assigneeId !== undefined && !can(user.role, 'inbox:assign') && body.assigneeId !== user.id) {
    throw createError({ statusCode: 403, statusMessage: 'Kamu tidak bisa memindahkan percakapan ke orang lain' })
  }

  const { before, after } = await withWorkspace(user.workspaceId, async (tx) => {
    const conv = await loadConversation(tx, user, id)
    if (body.assigneeId !== undefined && !can(user.role, 'inbox:assign') && conv.assigneeId && conv.assigneeId !== user.id) {
      throw createError({ statusCode: 403, statusMessage: 'Percakapan ini sudah ditangani orang lain' })
    }
    if (body.assigneeId) {
      const [member] = await tx.select({ id: schema.users.id }).from(schema.users).where(and(
        eq(schema.users.id, body.assigneeId), eq(schema.users.workspaceId, user.workspaceId), eq(schema.users.active, true)
      )).limit(1)
      if (!member) throw createError({ statusCode: 422, statusMessage: 'Anggota tidak ditemukan' })
    }
    const [after] = await tx.update(schema.conversations).set({
      ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
      ...(body.mode ? { mode: body.mode } : {}),
      ...(body.status ? { status: body.status } : {}),
      updatedAt: new Date()
    }).where(eq(schema.conversations.id, conv.id)).returning()
    const changes: [string, unknown, unknown][] = []
    if (body.assigneeId !== undefined && body.assigneeId !== conv.assigneeId) changes.push(['conversation.assigned', conv.assigneeId, body.assigneeId])
    if (body.mode && body.mode !== conv.mode) changes.push(['conversation.mode_changed', conv.mode, body.mode])
    if (body.status && body.status !== conv.status) changes.push([body.status === 'closed' ? 'conversation.closed' : 'conversation.reopened', conv.status, body.status])
    for (const [verb, from, to] of changes) {
      await tx.insert(schema.activities).values({ workspaceId: user.workspaceId, actorType: 'user', actorId: user.id, verb, objectType: 'conversation', objectId: conv.id, meta: { from, to } })
    }
    return { before: conv, after: after! }
  }).catch((err) => {
    // The partial unique index allows one open conversation per contact/channel.
    if ((err as { code?: string }).code === '23505') throw createError({ statusCode: 409, statusMessage: 'Pelanggan ini sudah punya percakapan lain yang terbuka' })
    throw err
  })

  if (body.assigneeId !== undefined && body.assigneeId !== before.assigneeId) {
    await audit(event, { action: 'conversation.assign', targetType: 'conversation', targetId: id, meta: { to: body.assigneeId } })
  }
  const redis = useServices().redis
  // Publish for both the old and the new assignee so the old one's view updates too.
  await publish(redis, { type: 'conversation.updated', workspaceId: user.workspaceId, conversationId: id, assigneeId: after.assigneeId })
  if (before.assigneeId && before.assigneeId !== after.assigneeId) {
    await publish(redis, { type: 'conversation.updated', workspaceId: user.workspaceId, conversationId: id, assigneeId: before.assigneeId })
  }
  return after
})
