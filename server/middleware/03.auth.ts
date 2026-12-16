// Resolve and validate the session for every request except static assets.
const SKIP = /^\/(_nuxt|__nuxt|_ipx|favicon|robots\.txt|api\/health$|api\/_nuxt_icon)/

export default defineEventHandler(async (event) => {
  if (SKIP.test(event.path)) return
  if (!useRuntimeConfig().databaseUrl) return
  const ctx = await resolveSession(event)
  if (ctx) event.context.auth = ctx
})
