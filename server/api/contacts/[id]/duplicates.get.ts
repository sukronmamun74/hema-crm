import { findDuplicates } from '../../../services/contacts'

// FR-CONT-03: merge suggestions. Only for those who may merge.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'contacts:merge')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    const contact = await loadContact(tx, user, id)
    return contact.anonymizedAt ? [] : findDuplicates(tx, contact)
  })
})
