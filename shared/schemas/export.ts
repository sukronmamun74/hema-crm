import { z } from 'zod'

export const EXPORT_KIND_LABEL = { leads: 'Lead', contacts: 'Kontak', conversations: 'Percakapan (tanpa isi pesan)', followups: 'Follow-up', ai_runs: 'Pemakaian AI' } as const

export const exportCreateSchema = z.object({
  kind: z.enum(['leads', 'contacts', 'conversations', 'followups', 'ai_runs']),
  format: z.enum(['csv', 'xlsx']),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional()
}).strict().refine(v => !v.from || !v.to || v.from <= v.to, 'Tanggal awal harus sebelum tanggal akhir')
