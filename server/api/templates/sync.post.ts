import { and, eq, sql } from 'drizzle-orm'
import { templateVariableCount } from '#shared/schemas/inbox'
import { GraphError, listTemplates } from '../../services/whatsapp/graph'

// FR-SET-05: pull templates and their approval status from Meta for every active WhatsApp
// channel. Read-only towards Meta; locally an upsert by (name, language).
export default defineEventHandler(async (event) => {
  const { user } = requireChannelAdmin(event)
  const cfg = useRuntimeConfig()
  const channels = await withWorkspace(user.workspaceId, tx => tx.select().from(schema.channels)
    .where(and(
      // channels has no RLS (webhooks resolve the workspace from it): always filter explicitly.
      eq(schema.channels.workspaceId, user.workspaceId),
      eq(schema.channels.type, 'whatsapp'), eq(schema.channels.status, 'active')
    )))
  let synced = 0
  const errors: string[] = []
  for (const ch of channels) {
    if (ch.config.simulated || !ch.config.wabaId || !ch.accessTokenEnc) continue
    try {
      const remote = await listTemplates(decryptString(ch.accessTokenEnc, cfg.encryptionKey), cfg.meta.graphVersion, ch.config.wabaId)
      await withWorkspace(user.workspaceId, async (tx) => {
        for (const t of remote) {
          await tx.insert(schema.messageTemplates).values({
            workspaceId: user.workspaceId, name: t.name, language: t.language, category: t.category, body: t.body,
            variableCount: templateVariableCount(t.body), approved: t.status === 'APPROVED'
          }).onConflictDoUpdate({
            target: [schema.messageTemplates.workspaceId, schema.messageTemplates.name, schema.messageTemplates.language],
            set: { body: t.body, category: t.category, variableCount: templateVariableCount(t.body), approved: t.status === 'APPROVED', updatedAt: sql`now()` }
          })
        }
      })
      synced += remote.length
    } catch (err) {
      errors.push(`${ch.name}: ${err instanceof GraphError ? `Meta menolak (${err.status})` : 'gagal'}`)
    }
  }
  await audit(event, { action: 'template.synced', targetType: 'template', meta: { synced, errors: errors.length } })
  return { synced, errors, skipped: channels.filter(c => c.config.simulated || !c.config.wabaId).length }
})
