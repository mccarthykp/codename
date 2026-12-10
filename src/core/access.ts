import type { DemoState, Permission, Role, User } from './types.js'

export const users: User[] = [
  { id: 'ops', name: 'Alex Morgan', role: 'operations', title: 'Operations manager' },
  { id: 'finance', name: 'Kyle McCarthy', role: 'finance', title: 'Finance manager' },
  { id: 'admin', name: 'Kevin McCarthy', role: 'admin', title: 'Workspace admin' },
]

export const rolePermissions: Record<Role, Permission[]> = {
  operations: ['request', 'fulfill'],
  finance: ['finance', 'review', 'funding'],
  admin: ['request', 'fulfill', 'finance', 'review', 'funding', 'admin'],
}

export function can(state: DemoState, userId: string, permission: Permission): boolean {
  const user = users.find(person => person.id === userId)
  if (!user || !rolePermissions[user.role].includes(permission)) return false
  return state.grants[userId]?.includes(permission) ?? false
}

export function requirePermission(state: DemoState, userId: string, permission: Permission) {
  if (!can(state, userId, permission)) throw new Error('Your profile does not have permission for this action.')
}
