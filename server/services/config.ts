import type { StorageConfig } from './storage'

/** Build storage config from runtime values; R2 is used only when fully configured. */
export function storageConfig(r2: { accountId?: string, accessKeyId?: string, secretAccessKey?: string, bucket?: string }, localDir: string): StorageConfig {
  const complete = r2.accountId && r2.accessKeyId && r2.secretAccessKey && r2.bucket
  return {
    localDir,
    r2: complete ? { accountId: r2.accountId!, accessKeyId: r2.accessKeyId!, secretAccessKey: r2.secretAccessKey!, bucket: r2.bucket! } : undefined
  }
}
