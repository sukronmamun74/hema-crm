import { emitWebhook, leadPayload } from '../../services/webhooks'
import { and, asc, desc, eq, isNull } from 'drizzle-orm'
import { leadCreateSchema } from '#shared/schemas/crm'
import { normalizePhone } from '../../services/phone'
import { enqueueFollowups, scheduleForStage } from '../../services/followup'
import { publish } from '../../services/events'

// Manual lead (FR-LEAD-04): from an existing contact or a new WhatsApp number.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'leads:edit')
  const body = await readValidatedBody(event, leadCreateSchema.parse)

  const result = await withWorkspace(user.workspaceId, async (tx) => {
    let contactId = body.contactId
    if (contactId) {
      await loadContact(tx, user, contactId)
    } else {
      const phone = normalizePhone(body.phone)
      if (!phone) throw createError({ statusCode: 422, statusMessage: 'Nomor WhatsApp tidak valid' })
      const [created] = await tx.insert(schema.contacts).values({ workspaceId: user.workspaceId, phoneE164: phone, name: body.name ?? null })
        .onConflictDoNothing({ target: [schema.contacts.workspaceId, schema.contacts.phoneE164] }).returning({ id: schema.contacts.id })
      if (created) {
        contactId = created.id
        await tx.insert(schema.activities).values({ workspaceId: user.workspaceId, actorType: 'user', actorId: user.id, verb: 'contact.created', objectType: 'contact', objectId: created.id, meta: { via: 'manual' } })
      } else {
        // Never overwrite an existing contact, and don't hand agents a contact they can't see.
        const [existing] = await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.phoneE164, phone)).limit(1)
        const visible = existing && await loadContact(tx, user, existing.id).then(() => true, () => false)
        if (!visible) throw createError({ statusCode: 409, statusMessage: 'Nomor ini sudah terdaftar. Minta supervisor untuk membuat lead-nya.' })
        contactId = existing!.id
      }
    }

    const [open] = await tx.select({ id: schema.leads.id }).from(schema.leads)
      .where(and(eq(schema.leads.contactId, contactId!), eq(schema.leads.status, 'open'), isNull(schema.leads.deletedAt))).limit(1)
    if (open) throw createError({ statusCode: 409, statusMessage: 'Kontak ini masih punya lead yang terbuka', data: { leadId: open.id } })

    let stage
    if (body.stageId) {
      [stage] = await tx.select().from(schema.stages).where(and(eq(schema.stages.id, body.stageId), eq(schema.stages.kind, 'open'))).limit(1)
      if (!stage) throw createError({ statusCode: 422, statusMessage: 'Tahap tidak valid' })
    } else {
      const [p] = await tx.select({ id: schema.pipelines.id }).from(schema.pipelines).orderBy(desc(schema.pipelines.isDefault)).limit(1)
      if (p) [stage] = await tx.select().from(schema.stages).where(and(eq(schema.stages.pipelineId, p.id), eq(schema.stages.kind, 'open'))).orderBy(asc(schema.stages.position)).limit(1)
      if (!stage) throw createError({ statusCode: 422, statusMessage: 'Pipeline belum punya tahap' })
    }

    const [lead] = await tx.insert(schema.leads).values({
      workspaceId: user.workspaceId,
      contactId: contactId!,
      pipelineId: stage.pipelineId,
      stageId: stage.id,
      ownerId: user.role === 'agent' ? user.id : null,
      title: body.title ?? null,
      product: body.product ?? null,
      valueIdr: body.valueIdr ?? null,
      source: { channel: 'manual' }
    }).returning()
    await tx.insert(schema.activities).values({ workspaceId: user.workspaceId, actorType: 'user', actorId: user.id, verb: 'lead.created', objectType: 'lead', objectId: lead!.id, meta: { channel: 'manual', stageId: stage.id } })
    await emitWebhook(tx, user.workspaceId, 'lead.created', leadPayload(lead!))
    const tasks = await scheduleForStage(tx, lead!)
    return { lead: lead!, tasks }
  })

  const services = useServices()
  await enqueueFollowups(services, user.workspaceId, result.tasks)
  await publish(services.redis, { type: 'lead.updated', workspaceId: user.workspaceId, leadId: result.lead.id })
  setResponseStatus(event, 201)
  return result.lead
})
