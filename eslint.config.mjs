// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
  ignores: ['.output/**', '.nuxt/**', 'server/db/migrations/**', 'playwright-report/**', 'test-results/**']
})
