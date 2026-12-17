// Bundles worker/index.ts and the admin CLIs with all their dependencies into .output/,
// because the production image ships only .output/ (no node_modules, no pnpm/tsx).
import { build } from 'esbuild'

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  // CommonJS deps (ioredis, pino) call require(); give the ESM bundle a real one.
  banner: { js: 'import { createRequire as __cr } from \'node:module\'; const require = __cr(import.meta.url);' },
  // unzipper (via exceljs) lazily requires the AWS SDK only for its S3 reader, which we never
  // use (exports only write XLSX). Leave it unresolved instead of failing the bundle.
  external: ['@aws-sdk/client-s3'],
  logLevel: 'info'
}

await build({ ...common, entryPoints: ['worker/index.ts'], outfile: '.output/worker.mjs' })

// Admin CLIs for the server (docs/ops/go-live.md):
//   docker compose -f docker-compose.prod.yml run --rm app node .output/server/cli/create-owner.mjs
// They live under .output/server/ so the native argon2 module that Nitro already ships in
// .output/server/node_modules resolves at runtime (it cannot be bundled).
await build({
  ...common,
  external: [...common.external, '@node-rs/argon2'],
  entryPoints: { 'create-owner': 'scripts/create-owner.ts', 'unlock-user': 'scripts/unlock-user.ts', 'reset-2fa': 'scripts/reset-2fa.ts', 'migrate': 'scripts/migrate.ts' },
  outdir: '.output/server/cli',
  outExtension: { '.js': '.mjs' }
})
