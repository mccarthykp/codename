import { activeDelegation, agentPermissions, findRole, isWorkspaceAdmin, permissionPrerequisite, requirePermission, rolePermissions, workspaceRoles, workspaceUsers } from './access.js'
import { applyProcurementCommand } from './procurementCommands.js'
import { applyFinanceCommand } from './financeCommands.js'
import { shortText } from './requestText.js'
import { editOrgChart, removeOrgMember } from './orgChart.js'
import { applyRelayCommand } from './relayCommands.js'
import { pruneModelChoices } from './agent.js'
import { applyAgentCommand } from './agentCommands.js'
import { features } from './features.js'
import { newId } from './ids.js'
import { notify, notifyTeam } from './notify.js'
import { normalizeAccent } from './accent.js'
import { modelSession } from './types.js'
import type { Command, DemoState, OrderStatus, Permission, RoleDefinition } from './types.js'

const transitions: Record<OrderStatus, OrderStatus[]> = {
  pending: ['approved', 'declined'],
  approved: ['issued'],
  issued: ['shipped'],
  shipped: ['received'],
  received: [],
  declined: [],
}

function validatePermissions(allowed: Permission[], permissions: Permission[], fixed = false): Permission[] {
  if (permissions.some(permission => !allowed.includes(permission))) {
    throw new Error('Select permissions available for this role.')
  }
  const grants = new Set(permissions)
  if (fixed && grants.size !== allowed.length) {
    throw new Error('Workspace administrator access is fixed.')
  }
  for (const permission of grants) {
    const required = permissionPrerequisite(permission)
    if (required && !grants.has(required)) {
      throw new Error(required === 'finance'
        ? 'Finance access is required for approvals and financing requests.'
        : 'View org chart access is required to edit the org chart.')
    }
  }
  return allowed.filter(permission => grants.has(permission))
}

// Turning AI off suspends existing assignments. Allow removal and unrelated
// edits while it is off, but reject new grants, including from stale editors.
function checkAgentGrants(state: DemoState, permissions: Permission[], previous: Permission[] = []) {
  if (!permissions.some(item => agentPermissions.includes(item) && !previous.includes(item))) return
  if (!features.agent) throw new Error('This permission is unavailable.')
  if (state[modelSession] !== undefined) throw new Error('Hosted model access is managed on the server.')
  if (state.workspaceModel?.enabled !== true) throw new Error('Turn on AI features before granting Agent access.')
}

export function profilePhoneError(phone: string) {
  if (phone === '') return ''
  // North American numbers use ten digits. Area and exchange codes begin with 2–9.
  return typeof phone === 'string' && /^[2-9]\d{2}[2-9]\d{6}$/.test(phone)
    ? '' : 'Please enter a valid phone number.'
}

// Changing a role can revoke grants, but never turns on a permission for a member.
function updateMembers(state: DemoState, role: RoleDefinition, at: string) {
  for (const user of workspaceUsers(state)) {
    if (user.role !== role.id) continue
    const previous = state.grants[user.id]!
    const retained = previous.filter(permission => role.permissions.includes(permission))
    if (user.title !== role.name || retained.length !== previous.length) {
      notify(state, user.id, 'Your workspace role or permissions have been updated.', at)
    }
    user.title = role.name
    state.grants[user.id] = retained
  }
}

/** Returns a new snapshot only after the complete command passes validation. */
export function applyCommand(current: DemoState, userId: string, command: Command, at = new Date().toISOString()): DemoState {
  const members = workspaceUsers(current)
  const actor = members.find(user => user.id === userId)
  if (!actor) throw new Error('This profile is not in the workspace.')
  const now = Date.parse(at)
  const delegation = activeDelegation(current, now)
  if (command.type === 'placeOrgMember' || command.type === 'setOrgParent' || command.type === 'removeOrgMember') {
    requirePermission(current, userId, 'people.org-chart.edit', now)
    if (!members.some(user => user.id === command.userId)) throw new Error('Choose a current workspace member.')
    const next = {...current, orgChart:editOrgChart(current.orgChart ?? [], command)}
    if (!delegation) delete next.delegation
    return next
  }
  switch (command.type) {
    case 'editMessage':
    case 'deleteMessage':
    case 'toggleReaction':
    case 'createChatGroup':
    case 'addChatMember':
    case 'renameChat':
    case 'leaveChat':
    case 'removeChatMember':
    case 'sendMessage':
      return applyRelayCommand(current, userId, command, members, Boolean(delegation), at)
  }
  if (command.type === 'read' || command.type === 'readMany') {
    // Acknowledge the exact rows the user saw, even if another tab has
    // since added notices. Validate ownership for the whole batch.
    const ids = new Set(command.type === 'read' ? [command.notificationId] : command.notificationIds)
    const notifications = current.notifications.map(row => {
      if (row.kind === 'chat' && row.groupId) {
        if (!row.participants?.includes(userId) || !ids.delete(row.id) || row.readBy?.includes(userId)) return row
        return {...row, readBy:[...(row.readBy ?? []), userId]}
      }
      if (row.userId !== userId || !ids.delete(row.id) || row.read) return row
      return {...row, read:true}
    })
    if (ids.size) throw new Error('Notification unavailable for this profile.')
    const next = {...current, notifications}
    if (!delegation) delete next.delegation
    return next
  }
  const next = structuredClone(current)
  const admin = isWorkspaceAdmin(current, userId)
  if (!delegation) delete next.delegation
  switch (command.type) {
    case 'setWorkspaceAccent': {
      if (!admin) throw new Error('Only Workspace admins can change the workspace accent.')
      const accent = normalizeAccent(command.accent)
      if (!accent) throw new Error('Choose a valid workspace accent.')
      next.accent = accent
      break
    }
    case 'updateProfile': {
      const profile = next.users.find(user => user.id === userId)!
      if (command.phone !== undefined) {
        const error = profilePhoneError(command.phone)
        if (error) throw new Error(error)
        if (command.phone) profile.phone = command.phone
        else delete profile.phone
      }
      if (command.photo === null) delete profile.photo
      else if (command.photo !== undefined) {
        if (command.photo.length > 100000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(command.photo)) {
          throw new Error('Choose a valid profile photo.')
        }
        profile.photo = command.photo
      }
      break
    }
    case 'delegate':
    case 'editDelegation': {
      if (!admin) throw new Error('Only Workspace admins can delegate access.')
      if (command.type === 'editDelegation') {
        if (!delegation || delegation.id !== command.id) throw new Error('This delegation is no longer active.')
        if (delegation.revision !== command.revision) throw new Error('This delegation changed. Review the latest permissions and duration.')
      } else if (delegation) {
        throw new Error('End the current delegation first.')
      }
      const recipient = command.type === 'delegate' ? command.userId : delegation?.userId
      const target = members.find(user => user.id === recipient)
      if (!target || target.role === 'admin') throw new Error('Choose a current non-admin user.')
      const startsAt = delegation?.startsAt ?? now
      const expiresAt = startsAt + command.minutes * 60_000
      if (!Number.isSafeInteger(command.minutes) || command.minutes < 1 || !Number.isFinite(new Date(expiresAt).getTime())) {
        throw new Error('Enter a valid duration of at least one minute.')
      }
      if (expiresAt <= now) throw new Error('Choose a duration that ends in the future.')
      if (!Array.isArray(command.permissions) || !command.permissions.length) throw new Error('Select at least one temporary permission.')
      const saved = current.grants[target.id]!
      if (command.permissions.some(item => saved.includes(item))) throw new Error('This user already has one or more selected permissions.')
      const combined = validatePermissions(rolePermissions.admin, [...saved, ...command.permissions])
      const permissions = combined.filter(item => !saved.includes(item))
      checkAgentGrants(current, permissions, delegation?.permissions)
      if (delegation) {
        if (expiresAt === delegation.expiresAt && permissions.length === delegation.permissions.length &&
          permissions.every(item => delegation.permissions.includes(item))) return current
        next.delegation = { ...delegation, revision: delegation.revision + 1, expiresAt, permissions }
        notify(next, target.id, actor.name + ' updated your delegation. See Account → Profile for your permissions and end time.', at)
      } else {
        next.delegation = { id: newId(), revision: 0, grantedBy: userId, userId: target.id, startsAt, expiresAt, permissions }
        notify(next, target.id, actor.name + ' granted you temporary permissions for ' + command.minutes + ' min. See Account → Profile for details.', at)
      }
      break
    }
    case 'endDelegation': {
      if (!admin) throw new Error('Only Workspace admins can end delegation.')
      if (!delegation || delegation.id !== command.id) throw new Error('This delegation is no longer active.')
      delete next.delegation
      notify(next, delegation.userId, actor.name + ' ended your delegated workspace access.', at)
      break
    }
    case 'request':
    case 'prefer':
      applyProcurementCommand(current, next, command, userId, now, at)
      break
    case 'transition': {
      const isReview = command.status === 'approved' || command.status === 'declined'
      requirePermission(current, userId, isReview ? 'review' : 'fulfill', now)
      const order = next.orders.find(row => row.id === command.orderId)
      if (!order || !transitions[order.status].includes(command.status)) {
        throw new Error('The order has changed. Check its current status before continuing.')
      }
      if (isReview && userId === order.requestedBy) throw new Error('Another reviewer must decide this request.')
      const note = shortText(command.note ?? '')
      if (command.status === 'declined' && !note) throw new Error('Enter a reason for the requester.')
      order.status = command.status
      order.history.push({ status: command.status, at, actorId: userId, ...(note ? { note } : {}) })
      if (command.status === 'issued') {
        if (!order.requestNumber) throw new Error('Missing purchase request number.')
        order.poId = order.requestNumber.replace(/^REQ-/, 'PO-')
      }
      const message = (order.poId ?? order.requestNumber ?? order.id) + ' was ' + command.status + '.'
      const target = {kind: 'order', orderId: order.id} as const
      notify(next, order.requestedBy, message, at, target)
      if (command.status === 'issued' || command.status === 'received') {
        notifyTeam(next, 'review', message, at, target, order.requestedBy)
      }
      break
    }
    case 'removeRole': {
      requirePermission(current, userId, 'admin', now)
      const role = findRole(current, command.roleId)
      if (!role) throw new Error('Select an existing role.')
      if (role.id === 'admin') throw new Error('The Workspace admin role cannot be removed.')
      if (members.some(user => user.role === role.id)) {
        throw new Error('Reassign all users before removing this role.')
      }
      next.defaultRoles = next.defaultRoles.filter(item => item.id !== role.id)
      next.customRoles = next.customRoles.filter(item => item.id !== role.id)
      break
    }
    case 'addRole':
    case 'editRole': {
      requirePermission(current, userId, 'admin', now)
      const existing = command.type === 'editRole' ? findRole(next, command.roleId) : undefined
      if (command.type === 'editRole' && !existing) throw new Error('Select an existing role.')
      if (!admin && existing?.id === actor.role) throw new Error('You cannot edit your own role during delegation.')
      if (existing?.id === 'admin') throw new Error('The Workspace admin role cannot be edited.')
      const name = command.name.trim().replace(/\s+/g, ' ')
      if (!name || name.length > 60) throw new Error('Enter a role name of up to 60 characters.')
      if (workspaceRoles(current).some(role => role.id !== existing?.id && role.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('A role with this name already exists.')
      }
      const allowed = rolePermissions.admin.filter(item => item !== 'admin')
      const permissions = validatePermissions(allowed, command.permissions)
      if (existing) {
        existing.name = name
        existing.permissions = permissions
        updateMembers(next, existing, at)
      } else {
        next.customRoles.push({ id: `custom-${newId()}`, name, permissions })
      }
      break
    }
    case 'addUser': {
      requirePermission(current, userId, 'admin', now)
      const name = command.name?.trim().replace(/\s+/g, ' ')
      if (!name || name.length > 100) throw new Error('Enter a full name of up to 100 characters.')
      const email = command.email.trim().toLowerCase()
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Enter a valid email address.')
      }
      if (members.some(user => user.email === email)) throw new Error('This email is already in the workspace.')
      const role = findRole(current, command.role)
      if (!role) throw new Error('Select a workspace role.')
      if (!admin && role.id === 'admin') throw new Error('Only Workspace admins can add an administrator.')
      const grants = validatePermissions(role.permissions, command.permissions, role.id === 'admin')
      if (role.id !== 'admin') checkAgentGrants(current, grants)
      const id = newId()
      next.users.push({ id, name, email, role: role.id, title: role.name })
      next.grants[id] = grants
      break
    }
    case 'removeUser':
    case 'permissions': {
      requirePermission(current, userId, 'admin', now)
      const target = members.find(user => user.id === command.userId)
      if (!target) throw new Error('This user is no longer in the workspace.')
      if (!admin && (target.id === userId || target.role === 'admin')) {
        throw new Error('Delegated access cannot change your own account or a Workspace admin.')
      }
      if (command.type === 'removeUser') {
        if (target.id === delegation?.userId || target.id === delegation?.grantedBy) delete next.delegation
        if (target.id === userId) throw new Error('You cannot remove your own account.')
        delete next.grants[target.id]
        if (next.orgChart) next.orgChart = removeOrgMember(next.orgChart, target.id)
        delete next.agentModelChoices[target.id]
        delete next.agentEffortChoices[target.id]
        if (next.workspaceModel?.overrides) delete next.workspaceModel.overrides[target.id]
        next.skills = next.skills.filter(skill => skill.userId !== target.id)
        next.agentChats = next.agentChats.filter(chat => chat.userId !== target.id)
        const removed = next.users.find(user => user.id === target.id)!
        delete removed.phone
        delete removed.photo
        break
      }
      if (target.role === 'admin') throw new Error('Workspace administrator access is fixed.')
      const role = findRole(current, command.role ?? target.role)
      if (!role || role.id === 'admin') throw new Error('Select a non-administrator role.')
      next.grants[target.id] = validatePermissions(role.permissions, command.permissions)
      checkAgentGrants(current, next.grants[target.id]!, current.grants[target.id])
      const updated = next.users.find(user => user.id === target.id)!
      updated.role = role.id
      updated.title = role.name
      notify(next, target.id, 'Your workspace permissions have been updated.', at)
      break
    }
    case 'financing':
      applyFinanceCommand(current, next, command, userId, now, at)
      break
    default:
      applyAgentCommand(current, next, command, userId, members, admin, now, at)
  }
  pruneModelChoices(next, now)
  return next
}
