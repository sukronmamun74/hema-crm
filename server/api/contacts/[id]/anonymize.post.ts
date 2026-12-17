import { contactAnonymizeSchema } from '#shared/schemas/crm'
import { ContactOpError, anonymizeContact } from '../../../services/contacts'
import { deleteObject } from '../../../services/storage'

// FR-CONT-06 / UU PDP: owner-only, irreversible. Statistics keep their rows.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'contacts:anonymize')
  if (!user.twoFactorEnabled) throw createError({ statusCode: 403, statusMessage: 'Aktifkan 2FA dulu' })
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  await readValidatedBody(event, contactAnonymizeSchema.parse)
  const result = await withWorkspace(user.workspaceId, async (tx) => {
    await loadContact(tx, user, id)
    try {
      return await anonymizeContact(tx, user.workspaceId, id, user.id)
    } catch (err) {
      if (err instanceof ContactOpError) throw createError({ statusCode: err.status, statusMessage: err.message })
      throw err
    }
  })
  // After commit: remove stored media files (best effort; rows no longer point at them).
  const storage = useServices().config.storage
  let failed = 0
  for (const key of result.mediaKeys) await deleteObject(storage, key).catch(() => failed++)
  await audit(event, { action: 'contact.anonymized', targetType: 'contact', targetId: id, meta: { conversations: result.conversations, leads: result.leads, media: result.mediaKeys.length, mediaFailed: failed } })
  return { ok: true }
})
