import { and, eq, isNull, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { z } from 'zod'
import type { User } from '#auth-utils'

/**
 * Conversation visibility (SEC-AZ-2): supervisors and up see everything; agents only see
 * conversations assigned to them or still unassigned.
 */
export function conversationScope(user: User): SQL | undefined {
  if (can(user.role, 'inbox:view_all')) return undefined
  return or(eq(schema.conversations.assigneeId, user.id), isNull(schema.conversations.assigneeId))
}

export function canSeeConversation(user: User, assigneeId: string | null) {
  return can(user.role, 'inbox:view_all') || assigneeId === null || assigneeId === user.id
}

/** Load a conversation the user may see, else 404 (no existence oracle). */
export async function loadConversation(tx: Tx, user: User, id: string) {
  const [row] = await tx.select().from(schema.conversations)
    .where(and(eq(schema.conversations.id, id), conversationScope(user)))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Percakapan tidak ditemukan' })
  return row
}

export const uuidParam = z.object({ id: z.string().uuid() })
