import { randomUUID } from 'node:crypto'
import { chatSendSchema } from '#shared/schemas/webchat'
import { finishIngest, ingestMessage } from '../../../services/inbound'

// Visitor sends a message: stored exactly like an inbound WhatsApp message (inbox, lead, AI).
export default defineEventHandler(async (event) => {
  const { visitorId, channel } = await requireVisitor(event)
  await enforceRateLimit(event, `chat-send:${visitorId}`, 20, 60)
  await enforceRateLimit(event, `chat-send:ip:${clientIp(event)}`, 60, 60)
  const { text } = await readValidatedBody(event, chatSendSchema.parse)
  const services = useServices()
  const id = `webchat-in.${randomUUID()}`
  const result = await ingestMessage(services, channel.workspaceId, channel, {
    kind: 'message', phoneNumberId: channel.externalId, externalId: id, wamid: id, from: visitorId, profileName: null,
    timestamp: Math.floor(Date.now() / 1000), type: 'text', text, media: null, referral: null,
    identity: { kind: 'visitor', value: visitorId }
  })
  await finishIngest(services, channel.workspaceId, result)
  setResponseStatus(event, 201)
  return { ok: true }
})
