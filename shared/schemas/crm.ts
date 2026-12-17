import { z } from 'zod'

const tag = z.string().trim().min(1).max(30).regex(/^[\p{L}\p{N} _-]+$/u, 'Tag hanya huruf, angka, spasi, - dan _')
const idr = z.number().int().min(0).max(1_000_000_000_000)

export const leadListSchema = z.object({
  view: z.enum(['board', 'table']).default('board'),
  pipelineId: z.string().uuid().optional(),
  stageId: z.string().uuid().optional(),
  status: z.enum(['open', 'won', 'lost', 'all']).default('open'),
  owner: z.union([z.literal('me'), z.literal('none'), z.string().uuid()]).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['created', 'value', 'score', 'stage_age']).default('created'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).max(1000).default(1)
})

export const leadCreateSchema = z.object({
  contactId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(6).max(30).optional(),
  title: z.string().trim().max(160).optional(),
  product: z.string().trim().max(120).optional(),
  valueIdr: idr.optional(),
  stageId: z.string().uuid().optional()
}).strict().refine(v => v.contactId || v.phone, 'Pilih kontak atau isi nomor WhatsApp')

export const leadUpdateSchema = z.object({
  stageId: z.string().uuid().optional(),
  lostReason: z.string().trim().min(3).max(300).optional(),
  ownerId: z.string().uuid().nullable().optional(),
  title: z.string().trim().max(160).nullable().optional(),
  product: z.string().trim().max(120).nullable().optional(),
  valueIdr: idr.nullable().optional(),
  score: z.number().int().min(0).max(100).nullable().optional(),
  tags: z.array(tag).max(20).optional(),
  expectedCloseAt: z.string().datetime().nullable().optional()
}).strict().refine(v => Object.keys(v).length > 0, 'Tidak ada perubahan')

export const leadBulkSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('assign'), ids: z.array(z.string().uuid()).min(1).max(200), ownerId: z.string().uuid().nullable() }).strict(),
  z.object({ action: z.literal('tag'), ids: z.array(z.string().uuid()).min(1).max(200), tag }).strict(),
  z.object({ action: z.literal('move'), ids: z.array(z.string().uuid()).min(1).max(200), stageId: z.string().uuid(), lostReason: z.string().trim().min(3).max(300).optional() }).strict()
])

export const contactListSchema = z.object({
  q: z.string().trim().max(100).optional(),
  tag: tag.optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1)
})

export const contactUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).nullable().optional(),
  email: z.string().trim().toLowerCase().email().max(200).nullable().optional(),
  tags: z.array(tag).max(20).optional(),
  notes: z.string().trim().max(2000).nullable().optional()
}).strict().refine(v => Object.keys(v).length > 0, 'Tidak ada perubahan')

export const followupStepSchema = z.object({
  delayMinutes: z.number().int().min(60, 'Jeda langkah lanjutan minimal 1 jam').max(60 * 24 * 30),
  message: z.string().trim().min(1).max(1000),
  templateId: z.string().uuid().nullable().optional(),
  aiPersonal: z.boolean().default(false)
}).strict()

/** FR-FUP-04: at most 5 steps in total (step 1 + 4 extra). */
export const MAX_FOLLOWUP_STEPS = 5

const followupRuleFields = {
  name: z.string().trim().min(2).max(80),
  triggerStageId: z.string().uuid(),
  delayMinutes: z.number().int().min(5).max(60 * 24 * 30),
  message: z.string().trim().min(1).max(1000),
  templateId: z.string().uuid().nullable().optional(),
  aiPersonal: z.boolean(),
  extraSteps: z.array(followupStepSchema).max(MAX_FOLLOWUP_STEPS - 1, 'Maksimal 5 langkah'),
  active: z.boolean()
}

export const followupRuleSchema = z.object({
  ...followupRuleFields,
  aiPersonal: followupRuleFields.aiPersonal.default(false),
  extraSteps: followupRuleFields.extraSteps.default([]),
  active: followupRuleFields.active.default(true)
}).strict()

// No defaults here: a PATCH must not reset fields it does not mention.
export const followupRuleUpdateSchema = z.object(followupRuleFields).partial().strict()
  .refine(v => Object.keys(v).length > 0, 'Tidak ada perubahan')

export const followupListSchema = z.object({
  bucket: z.enum(['today', 'overdue', 'upcoming', 'done']).default('today'),
  mine: z.coerce.boolean().default(false)
})

export const followupCreateSchema = z.object({
  leadId: z.string().uuid(),
  dueAt: z.string().datetime(),
  kind: z.enum(['auto', 'reminder']).default('reminder'),
  message: z.string().trim().min(1).max(1000).optional(),
  note: z.string().trim().max(500).optional()
}).strict().refine(v => v.kind === 'reminder' || !!v.message, { message: 'Isi pesan untuk follow-up otomatis', path: ['message'] })

export const followupUpdateSchema = z.object({
  action: z.enum(['done', 'cancel', 'reschedule']),
  dueAt: z.string().datetime().optional(),
  note: z.string().trim().max(500).optional()
}).strict().refine(v => v.action !== 'reschedule' || !!v.dueAt, { message: 'Pilih waktu baru', path: ['dueAt'] })

/** Public web form (SEC-PUB-1): strict, consent required, nothing about existing contacts is returned. */
export const publicLeadSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(6).max(30),
  email: z.string().trim().toLowerCase().email().max(200).optional().or(z.literal('')),
  message: z.string().trim().max(1000).optional(),
  product: z.string().trim().max(120).optional(),
  consent: z.literal(true, { message: 'Persetujuan wajib dicentang' }),
  utm: z.object({
    source: z.string().max(100).optional(),
    medium: z.string().max(100).optional(),
    campaign: z.string().max(150).optional(),
    content: z.string().max(150).optional(),
    term: z.string().max(100).optional()
  }).strict().optional(),
  form: z.string().trim().max(60).optional(),
  turnstileToken: z.string().max(2048).optional()
}).strict()

export const contactMergeSchema = z.object({ sourceId: z.string().uuid() }).strict()
// The owner types the word to confirm an irreversible action (FR-CONT-06).
export const totpCodeSchema = z.string().regex(/^\d{6}$/, 'Masukkan 6 digit kode 2FA')
export const contactAnonymizeSchema = z.object({ confirm: z.literal('HAPUS'), totpCode: totpCodeSchema }).strict()
