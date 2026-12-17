import { z } from 'zod'

export const chatSessionSchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/),
  name: z.string().trim().min(2, 'Nama minimal 2 huruf').max(80),
  phone: z.string().trim().max(32).optional(),
  // Explicit consent to the privacy policy (UU PDP); stored with the policy version.
  consent: z.literal(true, { message: 'Setujui Kebijakan Privasi untuk mulai chat' }),
  turnstileToken: z.string().max(2048).optional()
}).strict()

export const chatSendSchema = z.object({
  text: z.string().trim().min(1).max(2000)
}).strict()

export const chatPollSchema = z.object({
  after: z.string().datetime().optional()
})
