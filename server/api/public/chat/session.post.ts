import { eq } from 'drizzle-orm'
import { chatSessionSchema } from '#shared/schemas/webchat'
import { normalizePhone } from '../../../services/phone'

// Start a website chat (FR-CHAN-08): creates the visitor contact and returns a signed token.
// The claimed phone is stored only if no other contact has it, so a visitor can never attach
// themselves to someone else's history; the CS can merge after checking.
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, `chat-session:ip:${clientIp(event)}`, 10, 60)
  const body = await readValidatedBody(event, chatSessionSchema.parse)
  const channel = await loadWebchatChannel({ key: body.key })
  if (!channel) throw createError({ statusCode: 404, statusMessage: 'Chat tidak tersedia' })
  const { visitorId, token } = issueVisitorToken(channel.id)
  const phone = body.phone ? normalizePhone(body.phone) : null

  await withWorkspace(channel.workspaceId, async (tx) => {
    const taken = phone ? (await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.phoneE164, phone)).limit(1))[0] : undefined
    const [contact] = await tx.insert(schema.contacts).values({
      workspaceId: channel.workspaceId, visitorId, name: body.name, phoneE164: taken ? null : phone
    }).returning({ id: schema.contacts.id })
    await tx.insert(schema.activities).values({
      workspaceId: channel.workspaceId, actorType: 'contact', actorId: contact!.id, verb: 'webchat.started', objectType: 'contact', objectId: contact!.id,
      meta: taken ? { claimedPhone: phone, phoneInUse: true } : {}
    })
  })
  setResponseStatus(event, 201)
  return { token, title: channel.config.title ?? channel.name, greeting: channel.config.greeting ?? 'Halo! Ada yang bisa kami bantu?' }
})
