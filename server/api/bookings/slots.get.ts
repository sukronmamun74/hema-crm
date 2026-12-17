import { bookingSlotsQuery } from '#shared/schemas/booking'
import { availableSlots, bookingConfig } from '../../services/bookings'

// Free start times on one day (start times only, SEC-BKG-6).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'bookings:manage')
  const { date } = await getValidatedQuery(event, bookingSlotsQuery.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    const { settings, timeZone } = await workspaceBookingCtx(tx, user.workspaceId)
    const cfg = bookingConfig(settings)
    if (!cfg.enabled) return { enabled: false, date, slots: [] as string[], slotMinutes: cfg.slotMinutes }
    return { enabled: true, date, slots: await availableSlots(tx, user.workspaceId, settings, date, new Date(), timeZone), slotMinutes: cfg.slotMinutes }
  })
})
