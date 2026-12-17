/**
 * Apply database migrations with the owner role (production migrate job).
 *   node .output/server/cli/migrate.mjs
 * Uses drizzle-orm's migrator (same journal and __drizzle_migrations table as drizzle-kit),
 * so the migrate image needs no dev dependencies or package manager. Locally keep `pnpm db:migrate`.
 */
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

async function main() {
  const url = process.env.NUXT_DATABASE_OWNER_URL
  if (!url) throw new Error('NUXT_DATABASE_OWNER_URL is required (owner role, never the app role)')
  const migrationsFolder = process.env.MIGRATIONS_DIR || 'server/db/migrations'
  const client = postgres(url, { max: 1, onnotice: () => {} })
  try {
    await migrate(drizzle(client), { migrationsFolder })
    console.log(`migrations applied from ${migrationsFolder}`)
  } finally {
    await client.end()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
