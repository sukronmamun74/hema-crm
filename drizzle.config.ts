import { defineConfig } from 'drizzle-kit'

// Migrations run with the owner role (NUXT_DATABASE_OWNER_URL); the app runs as hema_app
// with DML-only privileges (security.md §9.3).
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema',
  out: './server/db/migrations',
  dbCredentials: {
    url: process.env.NUXT_DATABASE_OWNER_URL ?? process.env.NUXT_DATABASE_URL ?? ''
  },
  strict: true,
  verbose: true
})
