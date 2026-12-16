// Minimal WhatsApp Cloud API client (FR-CHAN-01/05/09). Token always in the Authorization
// header (SEC-CHAN-1); host fixed to graph.facebook.com (SEC-CHAN-2); Graph error bodies are
// reduced to a code and never passed to clients.
import { MAX_MEDIA_BYTES } from '../storage'

const GRAPH = 'https://graph.facebook.com'
export const GRAPH_ID_RE = /^\d{5,20}$/
const MEDIA_HOSTS = [/^lookaside\.fbsbx\.com$/, /\.fbsbx\.com$/, /^scontent[\w.-]*\.whatsapp\.net$/]

export class GraphError extends Error {
  constructor(public status: number, public code: string, public retryable: boolean) {
    super(`graph error ${status} ${code}`)
  }
}

function version(v: string) {
  if (!/^v\d{1,2}\.\d$/.test(v)) throw new Error('invalid graph version')
  return v
}

export async function graph<T>(token: string, v: string, path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${GRAPH}/${version(v)}/${path}`, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json', ...init.headers }
    })
  } catch {
    throw new GraphError(0, 'network', true)
  }
  if (!res.ok) {
    let code = 'unknown'
    try {
      const body = await res.json() as { error?: { code?: number, error_subcode?: number } }
      code = String(body.error?.code ?? 'unknown')
    } catch { /* ignore */ }
    throw new GraphError(res.status, code, res.status === 429 || res.status >= 500)
  }
  return await res.json() as T
}

export async function testConnection(token: string, v: string, phoneNumberId: string) {
  if (!GRAPH_ID_RE.test(phoneNumberId)) throw new GraphError(400, 'invalid_id', false)
  const r = await graph<{ display_phone_number?: string, verified_name?: string }>(token, v, `${phoneNumberId}?fields=display_phone_number,verified_name`)
  return { displayPhone: r.display_phone_number ?? null, verifiedName: r.verified_name ?? null }
}

interface SendResult { messages?: { id: string }[] }

export async function sendText(token: string, v: string, phoneNumberId: string, to: string, body: string) {
  const r = await graph<SendResult>(token, v, `${phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body, preview_url: false } })
  })
  const id = r.messages?.[0]?.id
  if (!id) throw new GraphError(502, 'no_message_id', true)
  return id
}

export async function sendTemplate(token: string, v: string, phoneNumberId: string, to: string, name: string, language: string, params: string[]) {
  const r = await graph<SendResult>(token, v, `${phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name,
        language: { code: language },
        components: params.length ? [{ type: 'body', parameters: params.map(text => ({ type: 'text', text })) }] : []
      }
    })
  })
  const id = r.messages?.[0]?.id
  if (!id) throw new GraphError(502, 'no_message_id', true)
  return id
}

/** Download inbound media right away (Meta URLs expire), capped at 16 MB while streaming. */
export async function downloadMedia(token: string, v: string, mediaId: string): Promise<{ data: Buffer, declaredMime: string | null }> {
  if (!GRAPH_ID_RE.test(mediaId)) throw new GraphError(400, 'invalid_media_id', false)
  const meta = await graph<{ url?: string, mime_type?: string, file_size?: number }>(token, v, mediaId)
  if (!meta.url) throw new GraphError(502, 'no_media_url', true)
  if (meta.file_size && meta.file_size > MAX_MEDIA_BYTES) throw new GraphError(413, 'too_large', false)

  const data = await downloadUrl(meta.url, MEDIA_HOSTS, token)
  return { data, declaredMime: meta.mime_type ?? null }
}

function allowedHost(url: string, hosts: RegExp[]) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && hosts.some(re => re.test(u.hostname))
  } catch {
    return false
  }
}

/**
 * Stream a Meta-hosted file, capped at 16 MB. Every hop (redirects included) must be an
 * allowlisted host (SEC-WH-7, anti-SSRF). The token is only sent when given.
 */
export async function downloadUrl(start: string, hosts: RegExp[], token?: string): Promise<Buffer> {
  let url = start
  for (let hop = 0; hop < 3; hop++) {
    if (!allowedHost(url, hosts)) throw new GraphError(400, 'media_host_not_allowed', false)
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: token ? { authorization: `Bearer ${token}` } : {} })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) throw new GraphError(502, 'bad_redirect', true)
      url = new URL(loc, url).toString()
      continue
    }
    if (!res.ok || !res.body) throw new GraphError(res.status, 'media_download', res.status >= 500)
    const chunks: Buffer[] = []
    let size = 0
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_MEDIA_BYTES) {
        await reader.cancel()
        throw new GraphError(413, 'too_large', false)
      }
      chunks.push(Buffer.from(value))
    }
    return Buffer.concat(chunks)
  }
  throw new GraphError(502, 'too_many_redirects', false)
}
