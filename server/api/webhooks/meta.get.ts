import { z } from 'zod'

// FR-CHAN-02: Meta verification handshake.
export default defineEventHandler(async (event) => {
  const q = await getValidatedQuery(event, z.object({
    'hub.mode': z.string().max(20),
    'hub.verify_token': z.string().max(256),
    'hub.challenge': z.string().max(256)
  }).partial().parse)
  const expected = useRuntimeConfig().meta.verifyToken
  if (!expected || q['hub.mode'] !== 'subscribe' || !q['hub.verify_token'] || !safeEqual(q['hub.verify_token'], expected)) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return q['hub.challenge'] ?? ''
})
