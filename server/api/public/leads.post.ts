import { and, asc, eq, isNull } from 'drizzle-orm'
import { publicLeadSchema } from '#shared/schemas/crm'
import { LEGAL_VERSION } from '#shared/utils/legal'
import { normalizePhone } from '../../services/phone'
import { ensureLead } from '../../services/leads'
import { publish } from '../../services/events'

const GENERIC = { ok: true, message: 'Terima kasih! Tim kami akan segera menghubungi Anda.' }

// Website lead form (FR-LEAD-01, SEC-PUB-1). The reply is the same whether the contact is new or
// known, existing contact data is never overwritten, and no free-text WhatsApp message is sent.
export default defineEventHandler(async (event) => {
  applyFormCors(event)
  await enforceRateLimit(event, `pub-lead:${clientIp(event) ?? 'unknown'}`, 10, 60)
  const raw = await readLimitedBody(event, 16 * 1024)
  let parsed
  try {
    parsed = publicLeadSchema.safeParse(JSON.parse(raw.length ? raw.toString('utf8') : '{}'))
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Data tidak valid' })
  }
  if (!parsed.success) throw createError({ statusCode: 422, statusMessage: 'Periksa kembali isian formulir', data: { issues: parsed.error.issues.map(i => ({ path: i.path, message: i.message })) } })
  const body = parsed.data
  if (!await verifyTurnstile(event, body.turnstileToken)) throw createError({ statusCode: 403, statusMessage: 'Verifikasi gagal, muat ulang halaman lalu coba lagi' })
  const phone = normalizePhone(body.phone)
  if (!phone) throw createError({ statusCode: 422, statusMessage: 'Nomor WhatsApp tidak valid' })

  const cfg = useRuntimeConfig(event).leadForm
  const [ws] = cfg.workspaceId
    ? await useDb().select({ id: schema.workspaces.id }).from(schema.workspaces).where(eq(schema.workspaces.id, cfg.workspaceId)).limit(1)
    : await useDb().select({ id: schema.workspaces.id }).from(schema.workspaces).orderBy(asc(schema.workspaces.createdAt)).limit(1)
  if (!ws) throw createError({ statusCode: 503, statusMessage: 'Formulir belum aktif' })

  const result = await withWorkspace(ws.id, async (tx) => {
    // A known number is left exactly as it is: the form cannot add or change contact data.
    const [inserted] = await tx.insert(schema.contacts).values({
      workspaceId: ws.id, phoneE164: phone, name: body.name, email: body.email || null, optInAt: new Date()
    }).onConflictDoNothing({ target: [schema.contacts.workspaceId, schema.contacts.phoneE164] }).returning()
    const [contact] = inserted
      ? [inserted]
      : await tx.select().from(schema.contacts).where(eq(schema.contacts.phoneE164, phone)).limit(1)
    if (!contact || contact.deletedAt || contact.anonymizedAt) return null
    const { lead, created } = await ensureLead(tx, {
      workspaceId: ws.id,
      contactId: contact.id,
      title: body.product ? `Form website: ${body.product}` : 'Form website',
      source: { channel: 'webform', form: body.form, utm: body.utm ?? null },
      scheduleFollowups: false
    })
    if (lead && created && body.product) await tx.update(schema.leads).set({ product: body.product }).where(eq(schema.leads.id, lead.id))
    if (lead) {
      await tx.insert(schema.activities).values({
        workspaceId: ws.id, actorType: 'contact', verb: 'form.submitted', objectType: 'lead', objectId: lead.id,
        meta: { form: body.form ?? null, hasMessage: !!body.message, utm: body.utm ?? null, consent: { version: LEGAL_VERSION, at: new Date().toISOString() } }
      })
      // One open reminder per lead, so repeated submissions can't flood the CS task list.
      const [pending] = await tx.select({ id: schema.followupTasks.id }).from(schema.followupTasks).where(and(
        eq(schema.followupTasks.leadId, lead.id), eq(schema.followupTasks.kind, 'reminder'), eq(schema.followupTasks.status, 'scheduled'), isNull(schema.followupTasks.ruleId)
      )).limit(1)
      // A reminder for the CS to reach out; the customer's own message is kept as the note.
      if (!pending) await tx.insert(schema.followupTasks).values({
        workspaceId: ws.id, leadId: lead.id, contactId: contact.id, kind: 'reminder', dueAt: new Date(),
        note: `${created ? 'Lead baru' : 'Kontak lama'} dari form website${body.message ? ` — pesan: ${body.message}` : ''}. Hubungi via WhatsApp.`,
        assigneeId: lead.ownerId
      })
    }
    return lead
  })

  if (result) {
    const redis = useServices().redis
    await publish(redis, { type: 'lead.updated', workspaceId: ws.id, leadId: result.id })
    await publish(redis, { type: 'followup.updated', workspaceId: ws.id })
  }
  setResponseStatus(event, 201)
  return GENERIC
})
