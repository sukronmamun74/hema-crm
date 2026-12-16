import { eq } from 'drizzle-orm'
import { inviteCreateSchema } from '#shared/schemas/auth'
import { assignableRoles } from '#shared/utils/permissions'

export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'team:manage')
  await enforceRateLimit(event, `invite-create:${user.id}`, 30, 60 * 60)
  const { email, role } = await readValidatedBody(event, inviteCreateSchema.parse)
  if (!assignableRoles(user.role).includes(role)) {
    throw createError({ statusCode: 403, statusMessage: 'Kamu tidak bisa mengundang dengan role ini' })
  }

  const db = useDb()
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1)
  if (existing) throw createError({ statusCode: 409, statusMessage: 'Email ini sudah terdaftar' })

  const token = randomToken()
  const [invite] = await db.insert(schema.invites).values({
    workspaceId: user.workspaceId,
    email,
    role,
    tokenHash: sha256(token),
    invitedBy: user.id,
    expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000)
  }).returning({ id: schema.invites.id })

  const link = `${getRequestURL(event).origin}/accept-invite?token=${token}`
  const emailed = await sendMail({ to: email, subject: `Undangan bergabung ke HEMA CRM`, text: `Buka tautan ini dalam 48 jam: ${link}`, link })
  await audit(event, { action: 'team.invite_created', targetType: 'invite', targetId: invite!.id, meta: { role } })
  setHeader(event, 'Cache-Control', 'no-store')
  // The link is returned to the inviter (owner/admin) so it can be shared manually
  // while no email provider is configured. It is shown once and never stored in plain text.
  return { id: invite!.id, link, emailed }
})
