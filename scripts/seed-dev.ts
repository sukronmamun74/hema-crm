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
  const password = process.env.SEED_PASSWORD ?? 'Demo-Hema-2026!'

  const client = postgres(url, { max: 1 })
  const db = drizzle(client, { schema })
  try {
    const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, 'owner@hema.test')).limit(1)
    if (exists) {
      console.log('seed: already present')
      return
    }
    const passwordHash = await hashPassword(password)
    const { workspace } = await createWorkspaceWithOwner(db, {
      workspace: 'Bekam Home Care (demo)',
      name: 'Pemilik Demo',
      email: 'owner@hema.test',
      passwordHash,
      totpSecretEnc: encryptString(DEV_TOTP_SECRET, key)
    })
    await db.insert(schema.users).values({ workspaceId: workspace.id, email: 'cs@hema.test', name: 'Rina CS', role: 'agent', passwordHash })
    console.log(`seed: owner@hema.test / cs@hema.test, password "${password}", owner TOTP secret ${DEV_TOTP_SECRET}`)
  } finally {
    await client.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
