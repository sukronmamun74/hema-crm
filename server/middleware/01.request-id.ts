import { randomUUID } from 'node:crypto'

const SAFE_ID = /^[\w-]{8,64}$/

// Attach a request id for log correlation. Cloudflare's CF-Ray is reused when present
// and well-formed; anything else from the client is ignored.
export default defineEventHandler((event) => {
  const incoming = getHeader(event, 'cf-ray')
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID()
  event.context.requestId = id
  setHeader(event, 'X-Request-Id', id)
})

declare module 'h3' {
  interface H3EventContext {
    requestId: string
  }
}
