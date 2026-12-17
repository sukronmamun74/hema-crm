import { and, asc, eq, gte, isNull, lt } from 'drizzle-orm'
import { bookingListQuery } from '#shared/schemas/booking'
import { zonedToUtc } from '../../services/bookings'

// FR-AI-04 / SEC-BKG-8: bookings in a date range. Agents only see bookings of contacts they can see.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'bookings:view')
  const q = await getValidatedQuery(event, bookingListQuery.parse)
  const spanDays = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000
  if (spanDays > 62) throw createError({ statusCode: 422, statusMessage: 'Rentang maksimal 62 hari' })

  return withWorkspace(user.workspaceId, async (tx) => {
    const { timeZone } = await workspaceBookingCtx(tx, user.workspaceId)
    const from = zonedToUtc(q.from, '00:00', timeZone)
    const to = new Date(zonedToUtc(q.to, '00:00', timeZone).getTime() + 86_400_000)
    const rows = await tx.select({
      id: schema.bookings.id,
      slotStart: schema.bookings.slotStart,
      slotEnd: schema.bookings.slotEnd,
      status: schema.bookings.status,
      source: schema.bookings.source,
      note: schema.bookings.note,
      conversationId: schema.bookings.conversationId,
      leadId: schema.bookings.leadId,
      contactId: schema.contacts.id,
      contactName: schema.contacts.name,
      contactPhone: schema.contacts.phoneE164
    }).from(schema.bookings)
      .innerJoin(schema.contacts, eq(schema.contacts.id, schema.bookings.contactId))
      .where(and(
        eq(schema.bookings.workspaceId, user.workspaceId),
        gte(schema.bookings.slotStart, from), lt(schema.bookings.slotStart, to),
        q.status ? eq(schema.bookings.status, q.status) : undefined,
        q.contactId ? eq(schema.bookings.contactId, q.contactId) : undefined,
        isNull(schema.contacts.deletedAt),
        can(user.role, 'bookings:view_all') ? undefined : contactScope(user)
      ))
      .orderBy(asc(schema.bookings.slotStart))
      .limit(500)
    return { timeZone, bookings: rows }
  })
})
