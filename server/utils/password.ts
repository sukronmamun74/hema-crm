import { hash, verify } from '@node-rs/argon2'

// Argon2id with OWASP minimum parameters: m=19 MiB, t=2, p=1 (SEC-AUTH-2).
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 } as const

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTS)
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password)
  } catch {
    return false
  }
}

// Used when the email does not exist, so a failed login costs the same time (SEC-AUTH-7).
let dummyHash: Promise<string> | undefined
export async function burnPasswordTime(password: string): Promise<void> {
  dummyHash ??= hashPassword('dummy-password-for-timing')
  await verifyPassword(await dummyHash, password)
}
