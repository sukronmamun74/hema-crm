// RBAC matrix from frd.md §1 (FR-AUTH-06). Enforced on the server; the UI only hides things.
export const ROLE_LIST = ['owner', 'admin', 'supervisor', 'agent', 'viewer'] as const
export type AppRole = typeof ROLE_LIST[number]

export const ROLE_LABEL: Record<AppRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  supervisor: 'Supervisor',
  agent: 'CS / Agent',
  viewer: 'Viewer'
}

const MATRIX = {
  'inbox:view': ['owner', 'admin', 'supervisor', 'agent'],
  'inbox:view_all': ['owner', 'admin', 'supervisor'],
  'inbox:reply': ['owner', 'admin', 'supervisor', 'agent'],
  'inbox:assign': ['owner', 'admin', 'supervisor'],
  'leads:view': ['owner', 'admin', 'supervisor', 'agent', 'viewer'],
  'leads:view_all': ['owner', 'admin', 'supervisor', 'viewer'],
  'leads:edit': ['owner', 'admin', 'supervisor', 'agent'],
  'leads:bulk': ['owner', 'admin', 'supervisor'],
  'contacts:anonymize': ['owner'],
  'contacts:merge': ['owner', 'admin', 'supervisor'],
  'pipeline:manage': ['owner', 'admin', 'supervisor'],
  'followup_rules:manage': ['owner', 'admin', 'supervisor'],
  'ai:manage': ['owner', 'admin'],
  'channels:manage': ['owner', 'admin'],
  'reports:view': ['owner', 'admin', 'supervisor', 'agent', 'viewer'],
  'reports:view_all': ['owner', 'admin', 'supervisor', 'viewer'],
  'data:export': ['owner', 'admin', 'supervisor'],
  'team:view': ['owner', 'admin'],
  'team:manage': ['owner', 'admin'],
  'audit:view': ['owner', 'admin'],
  'settings:manage': ['owner', 'admin'],
  // Fase 5 booking (security.md §17 SEC-BKG): agents see/manage only bookings of contacts they can see.
  'bookings:view': ['owner', 'admin', 'supervisor', 'agent'],
  'bookings:view_all': ['owner', 'admin', 'supervisor'],
  'bookings:manage': ['owner', 'admin', 'supervisor', 'agent'],
  'bookings:settings': ['owner', 'admin'],
  // Fase 5: outbound webhooks (SEC-OWH-1) and contact import (SEC-IMP-1).
  'webhooks:manage': ['owner', 'admin'],
  'contacts:import': ['owner', 'admin', 'supervisor']
} as const satisfies Record<string, readonly AppRole[]>

export type Permission = keyof typeof MATRIX

export function can(role: AppRole | undefined | null, permission: Permission): boolean {
  return !!role && (MATRIX[permission] as readonly AppRole[]).includes(role)
}

/** Roles that must have 2FA before using the app (FR-AUTH-02). */
export function requires2fa(role: AppRole): boolean {
  return role === 'owner' || role === 'admin'
}

/** Which roles an actor may assign / manage. Admins cannot touch owners or create owners. */
export function assignableRoles(actor: AppRole | undefined): AppRole[] {
  if (actor === 'owner') return [...ROLE_LIST]
  if (actor === 'admin') return ['admin', 'supervisor', 'agent', 'viewer']
  return []
}
