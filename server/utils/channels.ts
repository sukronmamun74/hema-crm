/** Public view of a channel: the token is never returned, only whether it is set (SEC-CHAN-1). */
export function publicChannel(c: typeof schema.channels.$inferSelect) {
  return {
    id: c.id,
    type: c.type,
    name: c.name,
    externalId: c.externalId,
    displayPhone: c.config.displayPhone ?? null,
    wabaId: c.config.wabaId ?? null,
    simulated: !!c.config.simulated,
    pageId: c.config.pageId ?? null,
    pageName: c.config.pageName ?? null,
    allowedOrigins: c.config.allowedOrigins ?? [],
    title: c.config.title ?? null,
    greeting: c.config.greeting ?? null,
    tokenConfigured: !!c.accessTokenEnc,
    status: c.status,
    defaultMode: c.defaultMode,
    lastCheckedAt: c.lastCheckedAt,
    lastError: c.lastError
  }
}

/** Owner/admin with 2FA (requireAuth already blocks privileged roles without 2FA). */
export function requireChannelAdmin(event: Parameters<typeof requirePermission>[0]) {
  const ctx = requirePermission(event, 'channels:manage')
  if (!ctx.user.twoFactorEnabled) throw createError({ statusCode: 403, statusMessage: 'Aktifkan 2FA dulu' })
  return ctx
}
