import { eq } from 'drizzle-orm'
import { contactUpdateSchema } from '#shared/schemas/crm'

// Edit contact profile fields. The phone number is the identity and is not editable here.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:edit')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, contactUpdateSchema.parse)
  const row = await withWorkspace(user.workspaceId, async (tx) => {
    const contact = await loadContact(tx, user, id)
    if (contact.anonymizedAt) throw createError({ statusCode: 409, statusMessage: 'Kontak ini sudah dianonimkan' })
    const [row] = await tx.update(schema.contacts).set({ ...body, updatedAt: new Date() }).where(eq(schema.contacts.id, id)).returning()
    await tx.insert(schema.activities).values({ workspaceId: user.workspaceId, actorType: 'user', actorId: user.id, verb: 'contact.updated', objectType: 'contact', objectId: id, meta: { fields: Object.keys(body) } })
    return row
  })
  // Personal data change (SEC-AZ-5): which fields, never the values.
  await audit(event, { action: 'contact.updated', targetType: 'contact', targetId: id, meta: { fields: Object.keys(body) } })
  return row
})
