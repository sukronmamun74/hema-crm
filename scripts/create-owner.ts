/**
 * Create the workspace and its first owner account (run once per installation).
 *
 *   pnpm user:create-owner
 *
 * Asks for workspace name, owner name, email and password interactively; the password is never
 * passed on the command line. Uses NUXT_DATABASE_URL (the DML-only hema_app role).
 * The owner must enable 2FA at first login.
 */
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { drizzle } from 'drizzle-orm/postgres-js'
import { eq, sql } from 'drizzle-orm'
import postgres from 'postgres'
import * as schema from '../server/db/schema'
import { hashPassword } from '../server/utils/password'
import { passwordProblem } from '../shared/utils/password-policy'
import { DEFAULT_STAGES } from '../shared/utils/defaults'

async function askHidden(rl: ReturnType<typeof createInterface>, q: string): Promise<string> {
  const out = stdout as typeof stdout & { _muted?: boolean }
  const write = out.write.bind(out)
  out.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    if (typeof chunk === 'string' && chunk.startsWith(q)) return write(chunk, ...rest as [])
    return true
  }) as typeof out.write
  try {
    return await rl.question(q)
  } finally {
    out.write = write
    write('\n')
  }
}

export async function createWorkspaceWithOwner(db: ReturnType<typeof drizzle<typeof schema>>, input: {
  workspace: string
  name: string
  email: string
  passwordHash: string
  totpSecretEnc?: string
}) {
  return db.transaction(async (tx) => {
    const [ws] = await tx.insert(schema.workspaces).values({ name: input.workspace }).returning()
    const [owner] = await tx.insert(schema.users).values({
      workspaceId: ws!.id,
      email: input.email.toLowerCase(),
      name: input.name,
      role: 'owner',
      passwordHash: input.passwordHash,
      ...(input.totpSecretEnc ? { totpSecretEnc: input.totpSecretEnc, totpEnabledAt: new Date() } : {})
    }).returning()
    await tx.execute(sql`select set_config('app.workspace_id', ${ws!.id}, true)`)
    const [pipeline] = await tx.insert(schema.pipelines).values({ workspaceId: ws!.id, name: 'Penjualan', isDefault: true }).returning()
    await tx.insert(schema.stages).values(DEFAULT_STAGES.map((s, i) => ({
      workspaceId: ws!.id, pipelineId: pipeline!.id, name: s.name, kind: s.kind, color: s.color, position: i
    })))
    await tx.insert(schema.auditLogs).values({ workspaceId: ws!.id, userId: owner!.id, action: 'workspace.created', meta: { via: 'cli' } })
    return { workspace: ws!, owner: owner! }
  })
}

async function main() {
  const url = process.env.NUXT_DATABASE_URL
  if (!url) throw new Error('NUXT_DATABASE_URL is not set')
  const client = postgres(url, { max: 1 })
  const db = drizzle(client, { schema })
  const rl = createInterface({ input: stdin, output: stdout })
  try {
    // Once per installation (litar L-DEP-4): a second workspace needs an explicit --force.
    const [existing] = await db.select({ id: schema.workspaces.id }).from(schema.workspaces).limit(1)
    if (existing && !process.argv.includes('--force')) throw new Error('Workspace sudah ada. Tambah owner/admin lewat Pengaturan → Tim, atau jalankan ulang dengan --force untuk workspace baru.')
    const workspace = (await rl.question('Nama bisnis/workspace: ')).trim()
    const name = (await rl.question('Nama owner: ')).trim()
    const email = (await rl.question('Email owner: ')).trim().toLowerCase()
    if (!workspace || name.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Input tidak valid')
    const [taken] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1)
    if (taken) throw new Error('Email sudah terdaftar')
    const password = await askHidden(rl, 'Password: ')
    const problem = passwordProblem(password, { email, name })
    if (problem) throw new Error(problem)
    if (password !== await askHidden(rl, 'Ulangi password: ')) throw new Error('Password tidak sama')

    const { workspace: ws } = await createWorkspaceWithOwner(db, { workspace, name, email, passwordHash: await hashPassword(password) })
    console.log(`\n✓ Workspace "${ws.name}" dan owner ${email} dibuat. Masuk lalu aktifkan verifikasi dua langkah.`)
  } finally {
    rl.close()
    await client.end()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(`✗ ${err instanceof Error ? err.message : err}`)
    process.exit(1)
  })
}
