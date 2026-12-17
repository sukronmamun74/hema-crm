import { contactMergeSchema } from '#shared/schemas/crm'
import { ContactOpError, mergeContacts } from '../../../services/contacts'

// FR-CONT-03: merge another contact into this one. Both must be visible to the user.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'contacts:merge')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const { sourceId } = await readValidatedBody(event, contactMergeSchema.parse)
  const moved = await withWorkspace(user.workspaceId, async (tx) => {
    await loadContact(tx, user, id)
    await loadContact(tx, user, sourceId)
    try {
      return await mergeContacts(tx, user.workspaceId, id, sourceId, user.id)
    } catch (err) {
      if (err instanceof ContactOpError) throw createError({ statusCode: err.status, statusMessage: err.message })
      throw err
    }
  })
  await audit(event, { action: 'contact.merged', targetType: 'contact', targetId: id, meta: { sourceId, ...moved } })
  return { ok: true, moved }
})
