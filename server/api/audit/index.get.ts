import { and, desc, eq, gte, like, lt, lte } from 'drizzle-orm'
import { auditListSchema } from '#shared/schemas/audit'

const PAGE = 50

// FR-SET-07: read-only audit log viewer. audit_logs has no RLS, so the workspace filter here
// is the only tenant boundary; it is always applied. Nothing in the UI can change or delete rows.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'audit:view')
  const q = await getValidatedQuery(event, auditListSchema.parse)
  const where = and(
    eq(schema.auditLogs.workspaceId, user.workspaceId),
    q.userId ? eq(schema.auditLogs.userId, q.userId) : undefined,
    // Prefix match on the action ("lead." finds every lead action); the regex keeps it to
    // [a-z0-9_.], so % and _ wildcards can only come from us.
    q.action ? like(schema.auditLogs.action, `${q.action.replace(/_/g, '\\_')}%`) : undefined,
    q.from ? gte(schema.auditLogs.createdAt, new Date(q.from)) : undefined,
    q.to ? lte(schema.auditLogs.createdAt, new Date(q.to)) : undefined,
    q.before ? lt(schema.auditLogs.createdAt, new Date(q.before)) : undefined
  )
  const rows = await useDb().select({
    id: schema.auditLogs.id,
    action: schema.auditLogs.action,
    targetType: schema.auditLogs.targetType,
    targetId: schema.auditLogs.targetId,
    ip: schema.auditLogs.ip,
    userAgent: schema.auditLogs.userAgent,
    meta: schema.auditLogs.meta,
    createdAt: schema.auditLogs.createdAt,
    userName: schema.users.name,
    userEmail: schema.users.email
  }).from(schema.auditLogs)
    .leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.userId))
    .where(where)
    .orderBy(desc(schema.auditLogs.createdAt))
    .limit(PAGE + 1)
  return { items: rows.slice(0, PAGE), nextBefore: rows.length > PAGE ? rows[PAGE - 1]!.createdAt : null }
})
