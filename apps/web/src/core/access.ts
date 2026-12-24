import { features } from './features.js'
import { modelPermissions, modelSession, peoplePermissions } from './types.js'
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
export function workspaceUsers(state: Pick<DemoState, 'users' | 'grants'>) {
  return state.users.filter(user => Array.isArray(state.grants[user.id]))
}

export const rolePermissions: Record<BuiltInRole, Permission[]> = {
  operations: ['request', 'fulfill', ...modelPermissions, 'agent.modules.draft'],
  finance: ['finance', 'review', 'funding', ...modelPermissions, 'agent.modules.draft'],
  admin: ['request', 'fulfill', 'finance', 'review', 'funding', ...modelPermissions, 'agent.modules.draft', ...peoplePermissions, 'admin'],
}

export const agentPermissions: readonly Permission[] = [...modelPermissions, 'agent.modules.draft']

// Roles define eligibility. Only permanent workspace admins start with Agent.
export function initialUserGrants(role: Pick<RoleDefinition, 'id' | 'permissions'>): Permission[] {
  if (role.id === 'admin') return [...role.permissions]
  if (role.id.startsWith('custom-')) return []
  return role.permissions.filter(item => !agentPermissions.includes(item))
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

export function isWorkspaceAdmin(state: DemoState, userId: string) {
  return state.users.some(user => user.id === userId && user.role === 'admin')
    && state.grants[userId]?.includes('admin') === true
}

export function activeDelegation(state: DemoState, now = Date.now()) {
  const grant = state.delegation
  if (!grant || !Array.isArray(grant.permissions) || !grant.permissions.length
    || !Number.isFinite(now) || !Number.isFinite(grant.startsAt) || !Number.isFinite(grant.expiresAt)
    || now < grant.startsAt || now >= grant.expiresAt) return
  if (!isWorkspaceAdmin(state, grant.grantedBy) || !Array.isArray(state.grants[grant.userId])) return
  return state.users.some(user => user.id === grant.userId && user.role !== 'admin') ? grant : undefined
}

export function permissionPrerequisite(permission: Permission) {
  if (permission === 'review' || permission === 'funding') return 'finance'
  if (permission === 'people.org-chart.edit') return 'people.org-chart.read'
  return undefined
}

// Omitted features suspend existing permissions without rewriting saved roles.
export function permissionInstalled(permission: Permission) {
  if (agentPermissions.includes(permission)) return features.agent
  if (permission === 'request' || permission === 'fulfill') return features.procurement
  if (permission === 'review' || permission === 'finance' || permission === 'funding') return features.finance
  if (permission.startsWith('people.')) return features.people && (features.orgChart || !permission.startsWith('people.org-chart.'))
  return permission === 'admin'
}

// Saved access takes precedence if a user's role changes during a delegation.
export function permissionSource(state: DemoState, userId: string, permission: Permission, now = Date.now()): 'saved' | 'delegated' | undefined {
  if (!permissionInstalled(permission)) return
  const user = state.users.find(person => person.id === userId)
  if (!user) return
  // A saved prerequisite can be revoked during a temporary write grant.
  const prerequisite = permissionPrerequisite(permission)
  if (prerequisite && !can(state, userId, prerequisite, now)) return
  if (agentPermissions.includes(permission)) {
    const session = state[modelSession]
    if (session !== undefined) {
      if (session?.userId === userId && state.grants[userId] &&
          (permission === 'codenameModel' || permission === 'workspaceModel') && session[permission]) return 'saved'
      return
    }
    if (state.workspaceModel?.enabled !== true) return
  }
  if (state.grants[userId]?.includes(permission) && findRole(state, user.role)?.permissions.includes(permission)) return 'saved'

  const grant = activeDelegation(state, now)
  if (grant?.userId !== userId || !grant.permissions.includes(permission)) return
  return 'delegated'
}

export function canUseAgent(state: DemoState, userId: string, now = Date.now()) {
  return modelPermissions.some(permission => can(state, userId, permission, now))
}

export function can(state: DemoState, userId: string, permission: Permission, now = Date.now()): boolean {
  return permissionSource(state, userId, permission, now) !== undefined
}

export function requirePermission(state: DemoState, userId: string, permission: Permission, now = Date.now()) {
  if (!can(state, userId, permission, now)) throw new Error('Your profile does not have permission for this action.')
}
