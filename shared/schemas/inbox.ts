import { z } from 'zod'

const mode = z.enum(['ai', 'assist', 'human']).default('assist')
const metaId = (label: string) => z.string().regex(/^\d{5,20}$/, `${label} hanya angka`)
const token = z.string().trim().min(20, 'Token terlalu pendek').max(1024)
const origin = z.string().trim().max(200).regex(/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i, 'Tulis asal website, mis. https://bekamku.id (tanpa / di akhir)')
const origins = z.array(origin).min(1, 'Minimal satu website').max(10)

export const channelCreateSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('whatsapp').default('whatsapp'),
    name: z.string().trim().min(2).max(60),
    phoneNumberId: metaId('Phone number ID'),
    wabaId: metaId('WABA ID'),
    accessToken: token,
    defaultMode: mode
  }).strict(),
  z.object({ type: z.literal('messenger'), name: z.string().trim().min(2).max(60), pageId: metaId('Page ID'), accessToken: token, defaultMode: mode }).strict(),
  z.object({ type: z.literal('instagram'), name: z.string().trim().min(2).max(60), pageId: metaId('Page ID'), igId: metaId('Instagram account ID'), accessToken: token, defaultMode: mode }).strict(),
  z.object({ type: z.literal('lead_ads'), name: z.string().trim().min(2).max(60), pageId: metaId('Page ID'), accessToken: token }).strict(),
  z.object({
    type: z.literal('webchat'),
    name: z.string().trim().min(2).max(60),
    allowedOrigins: origins,
    title: z.string().trim().max(60).optional(),
    greeting: z.string().trim().max(300).optional(),
    defaultMode: mode
  }).strict()
])

export const channelUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  accessToken: token.optional(),
  defaultMode: z.enum(['ai', 'assist', 'human']).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  allowedOrigins: origins.optional(),
  title: z.string().trim().max(60).optional(),
  greeting: z.string().trim().max(300).optional()
}).strict()

export const conversationListSchema = z.object({
  filter: z.enum(['all', 'mine', 'unassigned', 'waiting', 'closed']).default('all'),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().datetime().optional()
})

export const messageListSchema = z.object({
  before: z.string().datetime().optional()
})

export const sendMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), body: z.string().trim().min(1, 'Pesan kosong').max(4096), aiRunId: z.string().uuid().optional() }).strict(),
  z.object({ kind: z.literal('note'), body: z.string().trim().min(1).max(4096) }).strict(),
  z.object({ kind: z.literal('template'), templateId: z.string().uuid(), params: z.array(z.string().trim().max(500)).max(10) }).strict()
])

export const conversationUpdateSchema = z.object({
  assigneeId: z.string().uuid().nullable().optional(),
  mode: z.enum(['ai', 'assist', 'human']).optional(),
  status: z.enum(['open', 'closed']).optional()
}).strict().refine(v => Object.keys(v).length > 0, 'Tidak ada perubahan')

export const quickReplySchema = z.object({
  shortcut: z.string().trim().min(1).max(30).regex(/^[a-z0-9_-]+$/, 'Hanya huruf kecil, angka, - dan _'),
  body: z.string().trim().min(1).max(1000)
}).strict()

export const templateSchema = z.object({
  name: z.string().trim().min(1).max(512).regex(/^[a-z0-9_]+$/, 'Nama template: huruf kecil, angka, _'),
  language: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/).default('id'),
  category: z.enum(['UTILITY', 'MARKETING', 'AUTHENTICATION']).default('UTILITY'),
  body: z.string().trim().min(1).max(1024),
  approved: z.boolean().default(false)
}).strict()

/** Count {{1}}..{{n}} placeholders; they must be consecutive from 1. */
export function templateVariableCount(body: string) {
  const nums = [...body.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1]))
  return nums.length ? Math.max(...nums) : 0
}
