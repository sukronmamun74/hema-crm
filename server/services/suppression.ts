import { createHmac } from 'node:crypto'

/** HMAC of a normalised identifier; the key never leaves the server (litar L-IMP-3). */
export function suppressionHash(key: string, workspaceId: string, kind: 'phone' | 'email', value: string) {
  const v = kind === 'email' ? value.trim().toLowerCase() : value.trim()
  return createHmac('sha256', `suppress-v1:${key}`).update(`${workspaceId}:${kind}:${v}`).digest('base64url')
}
