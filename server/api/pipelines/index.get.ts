import { asc } from 'drizzle-orm'

// Pipelines with their stages, for the board, stage pickers and follow-up rules.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:view')
  return withWorkspace(user.workspaceId, async (tx) => {
    const pipelines = await tx.select().from(schema.pipelines).orderBy(asc(schema.pipelines.createdAt))
    const stages = await tx.select().from(schema.stages).orderBy(asc(schema.stages.position))
    return pipelines.map(p => ({
      id: p.id,
      name: p.name,
      isDefault: p.isDefault,
      stages: stages.filter(s => s.pipelineId === p.id).map(s => ({ id: s.id, name: s.name, kind: s.kind, color: s.color, position: s.position }))
    }))
  })
})
