import { z } from 'zod'

export const WEBHOOK_EVENT_OPTIONS = [
  { value: 'lead.created', label: 'Lead baru' },
  { value: 'lead.stage_changed', label: 'Tahap lead berubah (termasuk menang/gagal)' },
  { value: 'booking.created', label: 'Booking baru' },
  { value: 'booking.updated', label: 'Status booking berubah' }
] as const
const event = z.enum(['lead.created', 'lead.stage_changed', 'booking.created', 'booking.updated'])
const code = z.string().regex(/^\d{6}$/, 'Kode 2FA 6 digit')

export const webhookCreateSchema = z.object({
  url: z.string().trim().min(10).max(500),
  events: z.array(event).min(1).max(4),
  code
}).strict()

export const webhookUpdateSchema = z.object({
  url: z.string().trim().min(10).max(500).optional(),
  events: z.array(event).min(1).max(4).optional(),
  active: z.boolean().optional(),
  /** Required when the URL changes (SEC-OWH-1). */
  code: code.optional()
}).strict().refine(v => v.url === undefined || v.code !== undefined, { message: 'Kode 2FA wajib untuk mengubah URL', path: ['code'] })

export const webhookCodeSchema = z.object({ code }).strict()
