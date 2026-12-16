import { z } from 'zod'
import { PASSWORD_MAX_LENGTH } from '../utils/password-policy'
import { ROLE_LIST } from '../utils/permissions'

const email = z.string().trim().toLowerCase().email('Email tidak valid').max(254)

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password wajib diisi').max(PASSWORD_MAX_LENGTH)
}).strict()

export const twoFactorVerifySchema = z.object({
  code: z.string().trim().min(6).max(20)
}).strict()

export const totpCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Kode berisi 6 digit')
}).strict()

export const forgotPasswordSchema = z.object({ email }).strict()

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().max(PASSWORD_MAX_LENGTH)
}).strict()

export const inviteCreateSchema = z.object({
  email,
  role: z.enum(ROLE_LIST)
}).strict()

export const acceptInviteSchema = z.object({
  token: z.string().min(20).max(200),
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80),
  password: z.string().max(PASSWORD_MAX_LENGTH)
}).strict()

export const memberUpdateSchema = z.object({
  role: z.enum(ROLE_LIST).optional(),
  active: z.boolean().optional()
}).strict().refine(v => v.role !== undefined || v.active !== undefined, 'Tidak ada perubahan')

export const tokenQuerySchema = z.object({ token: z.string().min(20).max(200) })
