// "Keluar dari semua perangkat": revokes every session of the current user (SEC-AUTH-5).
export default defineEventHandler(async (event) => {
  const { user } = requireAuth(event, { allowWithout2fa: true })
  await revokeAllSessions(user.id)
  await audit(event, { action: 'user.logout_all' })
  await clearUserSession(event)
  return { ok: true }
})
