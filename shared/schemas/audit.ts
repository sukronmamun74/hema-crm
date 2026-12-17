import { z } from 'zod'

export const auditListSchema = z.object({
  userId: z.string().uuid().optional(),
  action: z.string().trim().max(60).regex(/^[a-z0-9_.]*$/).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  before: z.string().datetime().optional()
})
