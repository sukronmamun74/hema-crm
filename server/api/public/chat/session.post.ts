import { chatSessionSchema } from '#shared/schemas/webchat'
import { LEGAL_VERSION } from '#shared/utils/legal'
import { normalizePhone } from '../../../services/phone'

// Start a website chat (FR-CHAN-08): creates the visitor contact and returns a signed token.
// The phone typed by an anonymous visitor is unverified: it is never written to the contact's
// phone_e164 (that would let anyone pre-claim a customer's number and capture their later
// WhatsApp chats). It is kept as a claim in the activity log; the CS verifies and merges.
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, `chat-session:ip:${clientIp(event)}`, 10, 60)
  // Daily ceilings against contact spam and AI budget abuse by session cycling (litar M-2).
  await enforceRateLimit(event, `chat-session:ip-day:${clientIp(event)}`, 30, 86_400)
  const body = await readValidatedBody(event, chatSessionSchema.parse)
  // Bot check before anything is created (litar M-2r): stops scripted session cycling.
  if (!await verifyTurnstile(event, body.turnstileToken, WEBCHAT_CHECK)) throw createError({ statusCode: 403, statusMessage: 'Verifikasi gagal, muat ulang lalu coba lagi' })
  const channel = await loadWebchatChannel({ key: body.key })
  if (!channel) throw createError({ statusCode: 404, statusMessage: 'Chat tidak tersedia' })
  await enforceRateLimit(event, `chat-session:channel-day:${channel.id}`, 2000, 86_400)
  const { visitorId, token } = issueVisitorToken(channel.id)
  const phone = body.phone ? normalizePhone(body.phone) : null

  await withWorkspace(channel.workspaceId, async (tx) => {
    const [contact] = await tx.insert(schema.contacts).values({
      workspaceId: channel.workspaceId, visitorId, name: body.name
    }).returning({ id: schema.contacts.id })
    await tx.insert(schema.activities).values({
      workspaceId: channel.workspaceId, actorType: 'contact', actorId: contact!.id, verb: 'webchat.started', objectType: 'contact', objectId: contact!.id,
      meta: { consent: { version: LEGAL_VERSION, at: new Date().toISOString() }, ...(phone ? { claimedPhone: phone } : {}) }
    })
  })
  setResponseStatus(event, 201)
  return { token, title: channel.config.title ?? channel.name, greeting: channel.config.greeting ?? 'Halo! Ada yang bisa kami bantu?' }
})
