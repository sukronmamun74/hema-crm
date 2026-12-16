import { eq } from 'drizzle-orm'
import { loginSchema } from '#shared/schemas/auth'

const GENERIC = 'Email atau password salah'

// FR-AUTH-01 / SEC-AUTH-3 / SEC-AUTH-7
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, `login:ip:${clientIp(event)}`, 10, 60)
  const { email, password } = await readValidatedBody(event, loginSchema.parse)
  await enforceRateLimit(event, `login:email:${email}`, 10, 15 * 60)

  const db = useDb()
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1)

  if (!user || user.deletedAt) {
    await burnPasswordTime(password)
    await audit(event, { action: 'user.login_failed', meta: { reason: 'unknown_email' } })
    throw createError({ statusCode: 401, statusMessage: GENERIC })
  }

  const locked = isLocked(user)
  const ok = !locked && await verifyPassword(user.passwordHash, password)
  if (locked) await burnPasswordTime(password)

  if (!ok || !user.active) {
    if (!locked && !ok) await registerAuthFailure(event, user)
    await audit(event, { action: 'user.login_failed', workspaceId: user.workspaceId, userId: user.id, meta: { reason: locked ? 'locked' : ok ? 'inactive' : 'password' } })
    throw createError({ statusCode: 401, statusMessage: GENERIC })
  }

  if (user.totpEnabledAt) {
    // Password is right; finish login only after the second factor.
    // failedLogins is NOT reset here: it resets only once 2FA succeeds (startSession), so
    // re-entering the password cannot buy fresh 2FA guesses (litar F2).
    await replaceUserSession(event, { secure: { pending2fa: { userId: user.id, exp: Date.now() + PENDING_2FA_MS } } })
    return { next: '2fa' as const }
  }

  await startSession(event, user)
  return { next: requires2fa(user.role) ? '2fa-setup' as const : 'app' as const }
})
