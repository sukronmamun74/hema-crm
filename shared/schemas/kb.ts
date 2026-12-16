import { z } from 'zod'

const kbFields = {
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(10).max(20_000),
  category: z.string().trim().max(60).nullable().optional(),
  active: z.boolean()
}

export const kbArticleSchema = z.object({ ...kbFields, active: kbFields.active.default(true) }).strict()

// No defaults: a PATCH must not re-activate an article it does not mention.
export const kbArticleUpdateSchema = z.object(kbFields).partial().strict()
  .refine(v => Object.keys(v).length > 0, 'Tidak ada perubahan')

export const kbListSchema = z.object({
  q: z.string().trim().max(200).optional()
})
