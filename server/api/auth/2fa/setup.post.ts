import { eq } from 'drizzle-orm'
import QRCode from 'qrcode'

// Start 2FA enrolment: a new secret is kept encrypted as "pending" until a code confirms it.
export default defineEventHandler(async (event) => {
  const { user } = requireAuth(event, { allowWithout2fa: true })
  await enforceRateLimit(event, `2fa-setup:${user.id}`, 10, 15 * 60)
  if (user.twoFactorEnabled) throw createError({ statusCode: 409, statusMessage: 'Verifikasi dua langkah sudah aktif' })

  const secret = newTotpSecret()
  await useDb().update(schema.users).set({ totpPendingEnc: encryptSecret(secret) }).where(eq(schema.users.id, user.id))
  const uri = totpUri(secret, user.email)
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 240 })
  setHeader(event, 'Cache-Control', 'no-store')
  return { qr, secret }
})
