import { eq } from 'drizzle-orm'
import { bookingConfig } from '../../services/bookings'
import { DEFAULT_LOST_REASONS, DEFAULT_OUT_OF_HOURS_TEXT, DEFAULT_SLA_MINUTES } from '#shared/schemas/settings'

// Business settings (FR-SET-01..03, 06). Everyone signed in may read them: tags, lost reasons
// and SLA are used across the app; only settings:manage may change them.
export default defineEventHandler(async (event) => {
  const { user } = requireAuth(event)
  const [ws] = await useDb().select().from(schema.workspaces).where(eq(schema.workspaces.id, user.workspaceId)).limit(1)
  if (!ws) throw createError({ statusCode: 404, statusMessage: 'Workspace tidak ditemukan' })
  const s = ws.settings
  return {
    name: ws.name,
    timezone: ws.timezone,
    currency: ws.currency,
    businessHours: s.businessHours ?? null,
    holidays: s.holidays ?? [],
    outOfHoursReply: s.outOfHoursReply ?? { enabled: false, text: DEFAULT_OUT_OF_HOURS_TEXT },
    slaMinutes: { whatsapp: DEFAULT_SLA_MINUTES, instagram: DEFAULT_SLA_MINUTES, messenger: DEFAULT_SLA_MINUTES, webchat: DEFAULT_SLA_MINUTES, ...s.slaMinutes },
    tags: s.tags ?? [],
    lostReasons: s.lostReasons ?? DEFAULT_LOST_REASONS,
    booking: bookingConfig(s)
  }
})
