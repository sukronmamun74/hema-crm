import { tokenQuerySchema } from '#shared/schemas/auth'
import { ROLE_LABEL } from '#shared/utils/permissions'

// Lets the accept-invite page show who is invited to what, before the user picks a password.
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, `invite-check:ip:${clientIp(event)}`, 20, 15 * 60)
  const { token } = await getValidatedQuery(event, tokenQuerySchema.parse)
  const row = await findValidInvite(token)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Undangan tidak valid atau sudah kedaluwarsa' })
  return { email: row.i.email, role: row.i.role, roleLabel: ROLE_LABEL[row.i.role], workspace: row.w.name }
})
