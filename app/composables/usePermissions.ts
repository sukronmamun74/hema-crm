import type { Permission } from '#shared/utils/permissions'
import { can } from '#shared/utils/permissions'

/** UI-side permission checks (display only — the server enforces everything). */
export function usePermissions() {
  const { user } = useUserSession()
  return {
    can: (permission: Permission) => can(user.value?.role, permission),
    role: computed(() => user.value?.role)
  }
}
