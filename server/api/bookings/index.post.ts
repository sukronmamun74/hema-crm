import { z } from 'zod'
import { bookingCreateSchema } from '#shared/schemas/booking'
import { SLOT_REJECTION_LABEL, createBooking } from '../../services/bookings'
import { publish } from '../../services/events'

const keySchema = z.string().regex(/^[\w-]{8,64}$/)

// Manual booking by the CS (SEC-BKG-3/4/8): same atomic create as the AI, idempotent per request key.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'bookings:manage')
  const body = await readValidatedBody(event, bookingCreateSchema.parse)
  const key = keySchema.safeParse(getHeader(event, 'idempotency-key'))
  if (!key.success) throw createError({ statusCode: 400, statusMessage: 'Header Idempotency-Key wajib' })
  await enforceRateLimit(event, `booking:create:${user.id}`, 60, 3600)

  const result = await withWorkspace(user.workspaceId, async (tx) => {
    const contact = await loadContact(tx, user, body.contactId)
    const { settings, timeZone } = await workspaceBookingCtx(tx, user.workspaceId)
    return createBooking(tx, settings, {
      workspaceId: user.workspaceId, contactId: contact.id, day: body.date, time: body.time, note: body.note ?? null,
      source: 'manual', status: 'confirmed', createdBy: user.id, idempotencyKey: `manual:${user.id}:${key.data}`
    }, new Date(), timeZone)
  })
  if (!result.ok) throw createError({ statusCode: 422, statusMessage: SLOT_REJECTION_LABEL[result.reason] })
  if (!result.existing) await publish(useServices().redis, { type: 'booking.updated', workspaceId: user.workspaceId, bookingId: result.booking.id })
  setResponseStatus(event, result.existing ? 200 : 201)
  return { id: result.booking.id, slotStart: result.booking.slotStart, status: result.booking.status }
})
