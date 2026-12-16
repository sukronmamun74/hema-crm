import { and, eq, isNull, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { User } from '#auth-utils'

/** Agents see tasks assigned to them or unassigned tasks on leads they can see. */
export function followupScope(user: User): SQL | undefined {
  if (can(user.role, 'leads:view_all')) return undefined
  return or(
    eq(schema.followupTasks.assigneeId, user.id),
    and(isNull(schema.followupTasks.assigneeId), or(isNull(schema.leads.ownerId), eq(schema.leads.ownerId, user.id)))
  )
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

/** Start of the next WIB calendar day, as a UTC Date. */
export function endOfTodayWib(now = new Date()) {
  const local = new Date(now.getTime() + WIB_OFFSET_MS)
  local.setUTCHours(24, 0, 0, 0)
  return new Date(local.getTime() - WIB_OFFSET_MS)
}
