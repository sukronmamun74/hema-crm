import { and, eq, isNull } from 'drizzle-orm'
import { sendMessageSchema } from '#shared/schemas/inbox'
import { createOutboundMessage, enqueueOutbound } from '../../../services/outbound'
import { publish } from '../../../services/events'
import { canSendFreeText, supportsTemplates } from '../../../services/window'

// FR-INBOX-04/05/10: send text or template, or add an internal note.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'inbox:reply')
  await enforceRateLimit(event, `send:${user.id}`, 60, 60)
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const body = await readValidatedBody(event, sendMessageSchema.parse)
  const services = useServices()

  const { message, conv } = await withWorkspace(user.workspaceId, async (tx) => {
    const conv = await loadConversation(tx, user, id)
    if (body.kind === 'note') {
      const [note] = await tx.insert(schema.messages).values({
        workspaceId: user.workspaceId, conversationId: conv.id, direction: 'out', senderType: 'user', senderUserId: user.id,
        isInternalNote: true, body: body.body, status: 'sent'
      }).returning()
      return { message: note!, conv }
    }
    const [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, conv.contactId)).limit(1)
    if (contact?.optOutAt) throw createError({ statusCode: 422, statusMessage: 'Pelanggan sudah berhenti berlangganan (opt-out)' })
    if (body.kind === 'text') {
      if (!canSendFreeText(conv.channel, conv.lastInboundAt)) {
        throw createError({ statusCode: 422, statusMessage: supportsTemplates(conv.channel) ? 'Sudah lewat 24 jam sejak pesan terakhir pelanggan. Gunakan template.' : 'Sudah lewat 24 jam sejak pesan terakhir pelanggan; kanal ini tidak bisa dikirimi pesan sampai pelanggan membalas.' })
      }
      const message = await createOutboundMessage(tx, { workspaceId: user.workspaceId, conversationId: conv.id, senderType: 'user', senderUserId: user.id, body: body.body })
      if (body.aiRunId) {
        // FR-RPT-09: record that the CS used the AI draft and whether they edited it.
        const [run] = await tx.select({ id: schema.aiRuns.id, output: schema.aiRuns.output }).from(schema.aiRuns).where(and(
          eq(schema.aiRuns.id, body.aiRunId), eq(schema.aiRuns.conversationId, conv.id), isNull(schema.aiRuns.usedAt)
        )).limit(1)
        const reply = (run?.output as { reply?: string | null } | null)?.reply
        // Derived on the server from the text actually sent; whitespace-only changes don't count as edits (SEC-AIQ-1).
        const norm = (t: string) => t.replace(/\s+/g, ' ').trim()
        if (run && reply) await tx.update(schema.aiRuns).set({ usedAt: new Date(), edited: norm(reply) !== norm(body.body) }).where(and(eq(schema.aiRuns.id, run.id), isNull(schema.aiRuns.usedAt)))
      }
      return { message, conv }
    }
    if (!supportsTemplates(conv.channel)) throw createError({ statusCode: 422, statusMessage: 'Template hanya untuk WhatsApp' })
    const [tpl] = await tx.select().from(schema.messageTemplates)
      .where(and(eq(schema.messageTemplates.id, body.templateId), eq(schema.messageTemplates.approved, true))).limit(1)
    if (!tpl) throw createError({ statusCode: 422, statusMessage: 'Template tidak ditemukan atau belum disetujui' })
    if (body.params.length !== tpl.variableCount) throw createError({ statusCode: 422, statusMessage: `Template butuh ${tpl.variableCount} isian` })
    const rendered = tpl.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => body.params[Number(n) - 1] ?? '')
    const message = await createOutboundMessage(tx, {
      workspaceId: user.workspaceId, conversationId: conv.id, senderType: 'user', senderUserId: user.id, body: rendered,
      template: { name: tpl.name, language: tpl.language, params: body.params }
    })
    return { message, conv }
  })

  // Internal notes never reach the outbound queue (SEC-INBOX-10).
  if (!message.isInternalNote) await enqueueOutbound(services, user.workspaceId, message.id)
  await publish(services.redis, { type: 'message.created', workspaceId: user.workspaceId, conversationId: conv.id, assigneeId: conv.assigneeId, messageId: message.id })
  return { id: message.id, status: message.status, createdAt: message.createdAt }
})
