import type { H3Event } from 'h3'
import { and, eq, gt, inArray, isNull } from 'drizzle-orm'
import type { User } from '#auth-utils'
import type { AppRole, Permission } from '#shared/utils/permissions'
import { can, requires2fa } from '#shared/utils/permissions'

export const SESSION_IDLE_MS = 8 * 60 * 60 * 1000 // FR-AUTH-03: idle 8h
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000 // absolute 7 days
export const PENDING_2FA_MS = 5 * 60 * 1000

type UserRow = typeof schema.users.$inferSelect

export interface AuthContext {
  sid: string
  user: User
  needs2faSetup: boolean
}

declare module 'h3' {
  interface H3EventContext {
    auth?: AuthContext
  }
}

export function toSessionUser(u: UserRow): User {
  return {
    id: u.id,
    workspaceId: u.workspaceId,
    name: u.name,
    email: u.email,
    role: u.role as AppRole,
    twoFactorEnabled: !!u.totpEnabledAt
  }
}

/** Create a server-side session row and a fresh sealed cookie (new id = session fixation safe). */
export async function startSession(event: H3Event, u: UserRow) {
  const db = useDb()
  const [row] = await db.insert(schema.sessions).values({
    userId: u.id,
    ip: clientIp(event),
    userAgent: userAgent(event),
    expiresAt: new Date(Date.now() + SESSION_ABSOLUTE_MS)
  }).returning({ id: schema.sessions.id })
  await db.update(schema.users).set({ lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, u.id))
  await replaceUserSession(event, {
    user: toSessionUser(u),
    secure: { sid: row!.id },
    loggedInAt: Date.now()
  })
  await audit(event, { action: 'user.login', workspaceId: u.workspaceId, userId: u.id })
}

/**
 * Validate the cookie's session id against the database on every request. Revoked, expired,
 * idle, password-changed or deactivated sessions are cleared. Returns the auth context or null.
 */
export async function resolveSession(event: H3Event): Promise<AuthContext | null> {
  const session = await getUserSession(event)
  const sid = session.secure?.sid
  if (!sid || !session.user) return null

  const db = useDb()
  const now = new Date()
  const [row] = await db
    .select({ s: schema.sessions, u: schema.users })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(
      eq(schema.sessions.id, sid),
      isNull(schema.sessions.revokedAt),
      gt(schema.sessions.expiresAt, now),
      gt(schema.sessions.lastSeenAt, new Date(now.getTime() - SESSION_IDLE_MS)),
      eq(schema.users.active, true),
      isNull(schema.users.deletedAt)
    ))
    .limit(1)

  if (!row || row.u.passwordChangedAt > row.s.createdAt) {
    await clearUserSession(event)
    return null
  }

  if (now.getTime() - row.s.lastSeenAt.getTime() > 60_000) {
    await db.update(schema.sessions).set({ lastSeenAt: now }).where(eq(schema.sessions.id, sid))
  }

  // The database is the source of truth for role/name/2FA; refresh the cookie if it drifted.
  const fresh = toSessionUser(row.u)
  const u = session.user
  if (u.role !== fresh.role || u.name !== fresh.name || u.twoFactorEnabled !== fresh.twoFactorEnabled || u.email !== fresh.email) {
    await setUserSession(event, { user: fresh })
  }

  return { sid, user: fresh, needs2faSetup: requires2fa(fresh.role) && !fresh.twoFactorEnabled }
}

/**
 * Require a logged-in user. Owners/admins without 2FA may only reach the 2FA setup endpoints
 * until they enable it (FR-AUTH-02).
 */
export function requireAuth(event: H3Event, opts: { allowWithout2fa?: boolean } = {}): AuthContext {
  const ctx = event.context.auth
  if (!ctx) throw createError({ statusCode: 401, statusMessage: 'Silakan masuk terlebih dahulu' })
  if (ctx.needs2faSetup && !opts.allowWithout2fa) {
    throw createError({ statusCode: 403, statusMessage: 'Aktifkan verifikasi dua langkah terlebih dahulu', data: { code: '2FA_SETUP_REQUIRED' } })
  }
  return ctx
}

export function requirePermission(event: H3Event, permission: Permission): AuthContext {
  const ctx = requireAuth(event)
  if (!can(ctx.user.role, permission)) {
    throw createError({ statusCode: 403, statusMessage: 'Kamu tidak punya akses untuk tindakan ini' })
  }
  return ctx
}

export async function revokeAllSessions(userId: string, exceptSid?: string) {
  const db = useDb()
  const rows = await db.update(schema.sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt)))
    .returning({ id: schema.sessions.id })
  if (exceptSid && rows.some(r => r.id === exceptSid)) {
    await db.update(schema.sessions).set({ revokedAt: null }).where(eq(schema.sessions.id, exceptSid))
  }
  // Pushes stop with the sessions (SEC-PUSH-4); the kept session keeps its subscription.
  const revoked = rows.map(r => r.id).filter(id => id !== exceptSid)
  const [u] = revoked.length ? await db.select({ workspaceId: schema.users.workspaceId }).from(schema.users).where(eq(schema.users.id, userId)).limit(1) : []
  if (u) await withWorkspace(u.workspaceId, tx => tx.delete(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.sessionId, revoked)))
}
