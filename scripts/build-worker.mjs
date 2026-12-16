// Bundles worker/index.ts with all its dependencies into .output/worker.mjs,
// because the production image ships only .output/ (no node_modules).
import { build } from 'esbuild'

await build({
  entryPoints: ['worker/index.ts'],
  outfile: '.output/worker.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  // CommonJS deps (ioredis, pino) call require(); give the ESM bundle a real one.
  banner: { js: 'import { createRequire as __cr } from \'node:module\'; const require = __cr(import.meta.url);' },
  logLevel: 'info'
})
