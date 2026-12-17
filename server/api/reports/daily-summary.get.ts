import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'

const querySchema = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict()

// FR-RPT-14: the latest Analyst Agent summary. Workspace-wide numbers, so only roles that may
// see all reports get it (SEC-ANL-5).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'reports:view_all')
  const { day } = await getValidatedQuery(event, querySchema.parse)
  return withWorkspace(user.workspaceId, async (tx) => {
    const t = schema.dailySummaries
    const [row] = await tx.select({ day: t.day, summary: t.summary, recommendations: t.recommendations, metrics: t.metrics, createdAt: t.createdAt })
      .from(t).where(and(eq(t.workspaceId, user.workspaceId), day ? eq(t.day, day) : undefined))
      .orderBy(desc(t.day)).limit(1)
    return { summary: row ?? null }
  })
})
