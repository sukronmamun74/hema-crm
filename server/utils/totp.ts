import { generateSecret, generateURI, verifySync } from 'otplib'
import { decryptString, encryptString, randomToken, sha256 } from './crypto'

function key(): string {
  const k = useRuntimeConfig().encryptionKey
  if (!k) throw createError({ statusCode: 500, statusMessage: 'NUXT_ENCRYPTION_KEY is not configured' })
  return k
}

export function newTotpSecret() {
  return generateSecret()
}

export function encryptSecret(secret: string) {
  return encryptString(secret, key())
}

export function decryptSecret(enc: string) {
  return decryptString(enc, key())
}

export function totpUri(secret: string, email: string) {
  return generateURI({ issuer: 'HEMA CRM', label: email, secret })
}

/**
 * Verify a 6-digit code with ±30 s clock tolerance. `afterTimeStep` rejects a code that was
 * already used (replay protection). Returns the time step on success.
 */
export function checkTotp(secret: string, token: string, afterTimeStep?: number | null): number | null {
  if (!/^\d{6}$/.test(token)) return null
  const r = verifySync({ secret, token, epochTolerance: 30, ...(afterTimeStep != null ? { afterTimeStep } : {}) })
  return r.valid && 'timeStep' in r ? r.timeStep : null
}

/** 10 one-time backup codes, formatted xxxxx-xxxxx; only hashes are stored. */
export function newBackupCodes(): { plain: string[], hashes: string[] } {
  const plain = Array.from({ length: 10 }, () => {
    const raw = randomToken(8).replace(/[^a-z0-9]/gi, '').toLowerCase().padEnd(10, '0').slice(0, 10)
    return `${raw.slice(0, 5)}-${raw.slice(5)}`
  })
  return { plain, hashes: plain.map(c => sha256(c)) }
}

export function normalizeBackupCode(input: string) {
  return input.trim().toLowerCase().replace(/\s+/g, '')
}
