import { eq } from 'drizzle-orm'
import { workspaceSettingsSchema } from '#shared/schemas/settings'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'settings:manage')
  const { name, ...body } = await readValidatedBody(event, workspaceSettingsSchema.parse)
  if (body.booking && !can(user.role, 'bookings:settings')) throw createError({ statusCode: 403, statusMessage: 'Tidak punya akses' })
  const db = useDb()
  let previousBooking: unknown = null
  await db.transaction(async (tx) => {
    const [ws] = await tx.select({ settings: schema.workspaces.settings }).from(schema.workspaces)
      .where(eq(schema.workspaces.id, user.workspaceId)).for('update').limit(1)
    if (!ws) throw createError({ statusCode: 404, statusMessage: 'Workspace tidak ditemukan' })
    previousBooking = ws.settings.booking ?? null
    const dedupe = (a?: string[]) => (a ? [...new Set(a)] : undefined)
    const settings = { ...ws.settings, ...body, ...(body.tags ? { tags: dedupe(body.tags) } : {}), ...(body.lostReasons ? { lostReasons: dedupe(body.lostReasons) } : {}), ...(body.holidays ? { holidays: dedupe(body.holidays)!.sort() } : {}) }
    if (body.businessHours === null) delete settings.businessHours
    await tx.update(schema.workspaces).set({ settings: settings as typeof ws.settings, ...(name ? { name } : {}), updatedAt: new Date() }).where(eq(schema.workspaces.id, user.workspaceId))
  })
  await audit(event, { action: 'settings.update', targetType: 'workspace', targetId: user.workspaceId, meta: { fields: [...Object.keys(body), ...(name ? ['name'] : [])] } })
  // SEC-BKG: booking rules change who the AI may book and when; keep old and new values.
  if (body.booking) await audit(event, { action: 'booking.settings_changed', targetType: 'workspace', targetId: user.workspaceId, meta: { before: previousBooking, after: body.booking } })
  return { ok: true }
})
