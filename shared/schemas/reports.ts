import { z } from 'zod'

export const REPORT_CHANNELS = ['whatsapp', 'instagram', 'messenger', 'lead_ads', 'webform', 'webchat', 'manual'] as const
export const REPORT_MAX_DAYS = 366

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD')
  // Rejects well-formed but impossible dates such as 2026-02-30.
  .refine(d => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'Tanggal tidak valid')

/** Full report filters (FR-RPT-03..12). Dates are WIB calendar days, `to` inclusive. */
export const reportQuerySchema = z.object({
  from: day,
  to: day,
  channel: z.enum(REPORT_CHANNELS).optional(),
  assigneeId: z.uuid().optional()
}).refine(q => q.from <= q.to, { message: 'Tanggal awal harus sebelum tanggal akhir', path: ['from'] })
  .refine(q => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < REPORT_MAX_DAYS, { message: 'Rentang maksimal 1 tahun', path: ['to'] })

export type ReportQuery = z.infer<typeof reportQuerySchema>

export const CHANNEL_LABEL: Record<string, string> = {
  whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', lead_ads: 'Lead Ads',
  webform: 'Form web', webchat: 'Chat web', manual: 'Manual', lainnya: 'Lainnya'
}
