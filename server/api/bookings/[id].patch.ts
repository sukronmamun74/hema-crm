import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { BOOKING_TRANSITIONS, bookingUpdateSchema } from '#shared/schemas/booking'
import { publish } from '../../services/events'
import { bookingPayload, emitWebhook } from '../../services/webhooks'

// Change a booking's status (SEC-BKG-8/9): scoped like the list, only allowed transitions, logged.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'bookings:manage')
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'Booking tidak ditemukan' })
  const body = await readValidatedBody(event, bookingUpdateSchema.parse)
  await enforceRateLimit(event, `booking:update:${user.id}`, 120, 3600)

  const updated = await withWorkspace(user.workspaceId, async (tx) => {
    const [row] = await tx.select({ id: schema.bookings.id, status: schema.bookings.status }).from(schema.bookings)
      .innerJoin(schema.contacts, eq(schema.contacts.id, schema.bookings.contactId))
      .where(and(
        eq(schema.bookings.id, id.data), eq(schema.bookings.workspaceId, user.workspaceId), isNull(schema.contacts.deletedAt),
        can(user.role, 'bookings:view_all') ? undefined : contactScope(user)
      )).for('update', { of: schema.bookings }).limit(1)
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Booking tidak ditemukan' })
    if (row.status === body.status && body.note === undefined) return row
    // Closed bookings are history: no status change and no note edits (litar L-BKG-4).
    if (!BOOKING_TRANSITIONS[row.status].length) throw createError({ statusCode: 422, statusMessage: 'Booking ini sudah ditutup' })
    if (row.status !== body.status && !BOOKING_TRANSITIONS[row.status].includes(body.status)) {
      throw createError({ statusCode: 422, statusMessage: 'Perubahan status ini tidak diizinkan' })
    }
    const [b] = await tx.update(schema.bookings).set({
      status: body.status, ...(body.note !== undefined ? { note: body.note || null } : {}), updatedBy: user.id, updatedAt: new Date()
    }).where(eq(schema.bookings.id, row.id)).returning()
    if (row.status !== body.status) await emitWebhook(tx, user.workspaceId, 'booking.updated', bookingPayload(b!))
    await tx.insert(schema.activities).values({
      workspaceId: user.workspaceId, actorType: 'user', actorId: user.id, verb: 'booking.updated', objectType: 'booking', objectId: row.id,
      meta: { from: row.status, to: body.status, noteChanged: body.note !== undefined }
    })
    return { id: b!.id, status: b!.status }
  })
  await publish(useServices().redis, { type: 'booking.updated', workspaceId: user.workspaceId, bookingId: updated.id })
  return updated
})
