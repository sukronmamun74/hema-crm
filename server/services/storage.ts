import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { AwsClient } from 'aws4fetch'

/**
 * Media storage (FR-CHAN-09): Cloudflare R2 in production, a local folder in development.
 * Keys are random UUIDs (never user-supplied names). Files are only served through an
 * authenticated API route that checks access to the parent conversation (SEC-MEDIA-2).
 */
export interface StorageConfig {
  r2?: { accountId: string, accessKeyId: string, secretAccessKey: string, bucket: string }
  localDir: string
}

export const MEDIA_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024

function r2Url(cfg: NonNullable<StorageConfig['r2']>, key: string) {
  return `https://${cfg.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(cfg.bucket)}/${key}`
}

function localPath(cfg: StorageConfig, key: string) {
  if (!MEDIA_KEY_RE.test(key)) throw new Error('invalid media key')
  const base = resolve(cfg.localDir)
  const p = resolve(join(base, key))
  if (!p.startsWith(base + '/')) throw new Error('invalid media key')
  return p
}

export async function putObject(cfg: StorageConfig, key: string, data: Buffer, mime: string) {
  if (!MEDIA_KEY_RE.test(key)) throw new Error('invalid media key')
  if (cfg.r2) {
    const aws = new AwsClient({ accessKeyId: cfg.r2.accessKeyId, secretAccessKey: cfg.r2.secretAccessKey, service: 's3', region: 'auto' })
    const res = await aws.fetch(r2Url(cfg.r2, key), { method: 'PUT', body: new Uint8Array(data), headers: { 'content-type': mime } })
    if (!res.ok) throw new Error(`r2 put failed: ${res.status}`)
    return
  }
  await mkdir(resolve(cfg.localDir), { recursive: true, mode: 0o700 })
  await writeFile(localPath(cfg, key), data, { mode: 0o600 })
}

export async function getObject(cfg: StorageConfig, key: string): Promise<Buffer | null> {
  if (!MEDIA_KEY_RE.test(key)) return null
  if (cfg.r2) {
    const aws = new AwsClient({ accessKeyId: cfg.r2.accessKeyId, secretAccessKey: cfg.r2.secretAccessKey, service: 's3', region: 'auto' })
    const res = await aws.fetch(r2Url(cfg.r2, key))
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`r2 get failed: ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
  }
  try {
    return await readFile(localPath(cfg, key))
  } catch {
    return null
  }
}

export async function deleteObject(cfg: StorageConfig, key: string) {
  if (!MEDIA_KEY_RE.test(key)) return
  if (cfg.r2) {
    const aws = new AwsClient({ accessKeyId: cfg.r2.accessKeyId, secretAccessKey: cfg.r2.secretAccessKey, service: 's3', region: 'auto' })
    const res = await aws.fetch(r2Url(cfg.r2, key), { method: 'DELETE' })
    if (!res.ok && res.status !== 404) throw new Error(`r2 delete failed: ${res.status}`)
    return
  }
  await rm(localPath(cfg, key), { force: true })
}

/** Allowed media types, detected from magic bytes, not from the declared MIME (SEC-MEDIA-1). */
const OFFICE = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
])

export function sniffMime(buf: Buffer, declared?: string | null): string | null {
  const b = buf
  const has = (sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v)
  const ascii = (s: string, at = 0) => b.subarray(at, at + s.length).toString('latin1') === s
  if (has([0xFF, 0xD8, 0xFF])) return 'image/jpeg'
  if (has([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return 'image/png'
  if (ascii('GIF87a') || ascii('GIF89a')) return 'image/gif'
  if (ascii('RIFF') && ascii('WEBP', 8)) return 'image/webp'
  if (ascii('%PDF-')) return 'application/pdf'
  if (ascii('OggS')) return 'audio/ogg'
  if (ascii('#!AMR')) return 'audio/amr'
  if (ascii('ID3') || has([0xFF, 0xFB]) || has([0xFF, 0xF3]) || has([0xFF, 0xF2])) return 'audio/mpeg'
  if (ascii('ftyp', 4)) {
    const brand = b.subarray(8, 12).toString('latin1')
    if (brand.startsWith('3gp')) return 'video/3gpp'
    if (brand === 'M4A ') return 'audio/mp4'
    return 'video/mp4'
  }
  // Office files are ZIP containers; trust the declared type only when it is an Office type.
  if (has([0x50, 0x4B, 0x03, 0x04]) && declared && OFFICE.has(declared)) return declared
  return null
}

export function isInlineMime(mime: string) {
  return /^(image\/(jpeg|png|gif|webp)|audio\/|video\/)/.test(mime)
}
