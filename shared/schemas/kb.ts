import { z } from 'zod'

export const kbArticleSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(10).max(20_000),
  category: z.string().trim().max(60).nullable().optional(),
  active: z.boolean().default(true)
}).strict()

export const kbArticleUpdateSchema = kbArticleSchema.partial().strict()
  .refine(v => Object.keys(v).length > 0, 'Tidak ada perubahan')

export const kbListSchema = z.object({
  q: z.string().trim().max(200).optional()
})
