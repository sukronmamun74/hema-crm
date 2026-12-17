import { z } from 'zod'

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM')
const day = z.object({ open: hhmm, close: hhmm }).strict()
  .refine(d => d.open < d.close, 'Jam tutup harus setelah jam buka')
const label = z.string().trim().min(1).max(40)

export const SLA_CHANNELS = ['whatsapp', 'instagram', 'messenger', 'webchat'] as const

export const bookingSettingsSchema = z.object({
  enabled: z.boolean(),
  slotMinutes: z.number().int().min(15).max(480),
  capacity: z.number().int().min(1).max(100),
  horizonDays: z.number().int().min(1).max(60),
  leadTimeHours: z.number().int().min(0).max(72),
  aiEnabled: z.boolean(),
  aiStatus: z.enum(['pending', 'confirmed']),
  aiDailyCap: z.number().int().min(1).max(200)
}).strict()

export const workspaceSettingsSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  /** null = no limit (always open). */
  businessHours: z.array(day.nullable()).length(7).nullable().optional(),
  holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60).optional(),
  outOfHoursReply: z.object({ enabled: z.boolean(), text: z.string().trim().min(1).max(500) }).strict().optional(),
  slaMinutes: z.partialRecord(z.enum(SLA_CHANNELS), z.number().int().min(1).max(24 * 60)).optional(),
  tags: z.array(label).max(50).optional(),
  lostReasons: z.array(label).max(30).optional(),
  booking: bookingSettingsSchema.optional()
}).strict().refine(v => Object.keys(v).length > 0, 'Tidak ada perubahan')

export const DEFAULT_SLA_MINUTES = 5
export const DEFAULT_OUT_OF_HOURS_TEXT = 'Terima kasih sudah menghubungi kami. Saat ini di luar jam kerja; pesan Kakak akan kami balas segera di jam kerja berikutnya 🙏'
export const DEFAULT_LOST_REASONS = ['Harga tidak cocok', 'Pilih kompetitor', 'Tidak ada respons', 'Lokasi di luar jangkauan', 'Jadwal tidak cocok']
