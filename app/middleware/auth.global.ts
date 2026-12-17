import type { Permission } from '#shared/utils/permissions'
import { can, requires2fa } from '#shared/utils/permissions'

const GUEST_ONLY = ['/login', '/two-factor', '/forgot-password', '/reset-password']
// Legal pages are public for everyone, logged in or not.
const LEGAL = ['/privacy', '/terms']
const PUBLIC = [...GUEST_ONLY, '/accept-invite', ...LEGAL]

declare module '#app' {
  interface PageMeta {
    permission?: Permission
  }
}

export default defineNuxtRouteMiddleware((to) => {
  const { loggedIn, user } = useUserSession()

  if (LEGAL.includes(to.path)) return

  if (!loggedIn.value || !user.value) {
    if (PUBLIC.includes(to.path)) return
    return navigateTo({ path: '/login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} })
  }

  if (GUEST_ONLY.includes(to.path)) return navigateTo('/')

  // Owners/admins must enable 2FA before anything else (FR-AUTH-02).
  if (requires2fa(user.value.role) && !user.value.twoFactorEnabled && to.path !== '/settings/security') {
    return navigateTo('/settings/security')
  }

  if (to.meta.permission && !can(user.value.role, to.meta.permission)) {
    return abortNavigation(createError({ statusCode: 403, statusMessage: 'Kamu tidak punya akses ke halaman ini' }))
  }
})
