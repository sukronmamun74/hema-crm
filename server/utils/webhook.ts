import { createHmac } from 'node:crypto'
import type { H3Event } from 'h3'

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app_secret, raw body) (SEC-WH-1). */
export function validMetaSignature(raw: Buffer, header: string | undefined, appSecret: string) {
  if (!header || !/^sha256=[0-9a-f]{64}$/.test(header)) return false
  const expected = 'sha256=' + createHmac('sha256', appSecret).update(raw).digest('hex')
  return safeEqual(header, expected)
}

/** Read the raw body, aborting with 413 as soon as it exceeds `max` bytes (SEC-WH-4). */
export async function readLimitedBody(event: H3Event, max: number): Promise<Buffer> {
  const declared = Number(getHeader(event, 'content-length') ?? 0)
  if (declared > max) throw createError({ statusCode: 413, statusMessage: 'Payload too large' })
  const req = event.node.req
  // In-process requests ($fetch to our own route, e.g. the dev simulator) use unenv's mock
  // request, which cannot be streamed; read those normally, still capped. Real requests
  // (TCP or Unix socket) are streamed and cut off at the limit.
  if ('__unenv__' in req) {
    const raw = await readRawBody(event, false)
    if (raw && raw.length > max) throw createError({ statusCode: 413, statusMessage: 'Payload too large' })
    return raw ?? Buffer.alloc(0)
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    size += buf.length
    if (size > max) {
      req.destroy()
      throw createError({ statusCode: 413, statusMessage: 'Payload too large' })
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}
