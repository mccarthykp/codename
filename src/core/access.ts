import type { BuiltInRole, DemoState, Permission, Role, RoleDefinition, User } from './types.js'

export const roleTitles: Record<BuiltInRole, string> = {
  operations: 'Operations',
  finance: 'Finance',
  admin: 'Workspace admin',
}

export const seedUsers: (User & { role: BuiltInRole })[] = [
  { id: 'ops', name: 'Alex Morgan', role: 'operations', title: roleTitles.operations },
  { id: 'finance', name: 'Kyle McCarthy', role: 'finance', title: roleTitles.finance },
  { id: 'admin', name: 'Kevin McCarthy', role: 'admin', title: roleTitles.admin },
]

// Keep the full directory available for attribution on historical records.
export function workspaceUsers(state: DemoState) {
  return state.users.filter(user => Array.isArray(state.grants[user.id]))
}

export const rolePermissions: Record<BuiltInRole, Permission[]> = {
  operations: ['request', 'fulfill'],
  finance: ['finance', 'review', 'funding'],
  admin: ['request', 'fulfill', 'finance', 'review', 'funding', 'admin'],
}

// Workspace admin is fixed. Each workspace owns its editable default roles.
const adminRole: RoleDefinition = { id: 'admin', name: roleTitles.admin, permissions: rolePermissions.admin }

export function createDefaultRoles(): RoleDefinition[] {
  return (['operations', 'finance'] as const).map(id => ({
    id, name: roleTitles[id], permissions: [...rolePermissions[id]],
  }))
}

export function workspaceRoles(state: DemoState) {
  return [...state.defaultRoles, adminRole, ...state.customRoles]
}

export function findRole(state: DemoState, id: Role) {
  if (id === 'admin') return adminRole
  return state.defaultRoles.find(role => role.id === id) ?? state.customRoles.find(role => role.id === id)
}

export function can(state: DemoState, userId: string, permission: Permission): boolean {
  const user = state.users.find(person => person.id === userId)
  if (!user || (permission === 'admin' && user.role !== 'admin')) return false
  if (!findRole(state, user.role)?.permissions.includes(permission)) return false
  return state.grants[userId]?.includes(permission) ?? false
}

export function requirePermission(state: DemoState, userId: string, permission: Permission) {
  if (!can(state, userId, permission)) throw new Error('Your profile does not have permission for this action.')
}
