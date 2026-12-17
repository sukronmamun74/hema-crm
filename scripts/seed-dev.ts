/**
 * Local development / e2e seed. Refuses to run with NODE_ENV=production.
 * Creates (idempotently) a demo workspace with:
 *   owner@hema.test  (2FA enabled with a FIXED secret printed below — dev only)
 *   cs@hema.test     (agent)
 * Password for both: SEED_PASSWORD env or "Demo-Hema-2026!"
 */
import { drizzle } from 'drizzle-orm/postgres-js'
import { eq } from 'drizzle-orm'
import postgres from 'postgres'
import * as schema from '../server/db/schema'
import { encryptString } from '../server/utils/crypto'
import { hashPassword } from '../server/utils/password'
import { createWorkspaceWithOwner } from './create-owner'

export const DEV_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('seed-dev must never run in production')
  const url = process.env.NUXT_DATABASE_URL
  const key = process.env.NUXT_ENCRYPTION_KEY
  if (!url || !key) throw new Error('NUXT_DATABASE_URL and NUXT_ENCRYPTION_KEY are required')
  // The demo accounts use a public password and TOTP secret: only ever seed a local database.
  // "postgres" is deliberately not allowed: it is the production compose service name.
  const host = new URL(url).hostname
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    throw new Error(`seed-dev refuses to seed non-local database host "${host}"`)
  }
  if (process.env.ALLOW_DEV_SEED !== '1') throw new Error('set ALLOW_DEV_SEED=1 to confirm seeding demo accounts')
  const password = process.env.SEED_PASSWORD ?? 'Demo-Hema-2026!'

  const client = postgres(url, { max: 1 })
  const db = drizzle(client, { schema })
  try {
    const passwordHash = await hashPassword(password)
    const [existing] = await db.select({ workspaceId: schema.users.workspaceId }).from(schema.users).where(eq(schema.users.email, 'owner@hema.test')).limit(1)
    const workspaceId = existing?.workspaceId ?? (await createWorkspaceWithOwner(db, {
      workspace: 'Bekam Home Care (demo)',
      name: 'Pemilik Demo',
      email: 'owner@hema.test',
      passwordHash,
      totpSecretEnc: encryptString(DEV_TOTP_SECRET, key)
    })).workspace.id
    // cs@: everyday agent. cs2@: second agent so e2e stays under the per-email login limit.
    // lockout@: viewer used by e2e to exercise the account lockout.
    await db.insert(schema.users).values([
      { workspaceId, email: 'cs@hema.test', name: 'Rina CS', role: 'agent', passwordHash },
      { workspaceId, email: 'cs2@hema.test', name: 'Dimas CS', role: 'agent', passwordHash },
      { workspaceId, email: 'lockout@hema.test', name: 'Uji Kunci', role: 'viewer', passwordHash }
    ]).onConflictDoNothing({ target: schema.users.email })
    console.log(`seed: owner@hema.test / cs@hema.test, password "${password}", owner TOTP secret ${DEV_TOTP_SECRET}`)
  } finally {
    await client.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
