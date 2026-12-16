import type { AppRole } from '../utils/permissions'

declare module '#auth-utils' {
  interface User {
    id: string
    workspaceId: string
    name: string
    email: string
    role: AppRole
    twoFactorEnabled: boolean
  }

  interface UserSession {
    loggedInAt?: number
  }

  // Server-only part of the sealed cookie; never sent to the browser.
  interface SecureSessionData {
    sid?: string
    pending2fa?: { userId: string, exp: number }
  }
}

export {}
