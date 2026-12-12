import { can, findRole, requirePermission, rolePermissions, workspaceRoles, workspaceUsers } from './access.js'
import { quotes, suppliers } from './catalog.js'
import { getFinance } from './finance.js'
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
  if ((grants.has('review') || grants.has('funding')) && !grants.has('finance')) {
    throw new Error('Finance access is required for approvals and financing requests.')
  }
  return allowed.filter(permission => grants.has(permission))
}

function shortText(value: string): string {
  if (typeof value !== 'string' || value.trim().length > 240) throw new Error('Use up to 240 characters.')
  return value.trim()
}

function notify(state: DemoState, userId: string, message: string, createdAt: string, orderId?: string) {
  if (!state.grants[userId]) return
  const id = 'notice-' + (state.notifications.length + 1)
  state.notifications.unshift({ id, userId, message, createdAt, orderId, read: false })
}

function notifyTeam(state: DemoState, permission: Permission, message: string, at: string, orderId?: string, exceptUserId?: string) {
  for (const user of workspaceUsers(state)) {
    if (user.id !== exceptUserId && can(state, user.id, permission)) notify(state, user.id, message, at, orderId)
  }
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
  if (!members.some(user => user.id === userId)) throw new Error('This profile is not in the workspace.')
  const next = structuredClone(current)
  switch (command.type) {
    case 'request': {
      requirePermission(current, userId, 'request')
      const quote = quotes.find(row => row.id === command.quoteId)
      if (!quote) throw new Error('Select an available material quote.')
      if (!Number.isSafeInteger(command.quantity) || command.quantity < quote.minQty || command.quantity > 1_000_000) {
        throw new Error('Enter a whole quantity from ' + quote.minQty + ' to 1,000,000 lb.')
      }
      const id = 'REQ-' + (1041 + next.orders.length)
      next.orders.unshift({
        id, materialId: quote.materialId, supplierId: quote.supplierId, quantity: command.quantity,
        unitCents: quote.unitCents, leadDays: quote.leadDays, terms: quote.terms,
        requestedBy: userId, createdAt: at, note: shortText(command.note), status: 'pending',
        history: [{ status: 'pending', at, actorId: userId }],
      })
      notifyTeam(next, 'review', id + ' is ready for finance review.', at, id, userId)
      break
    }
    case 'transition': {
      const isReview = command.status === 'approved' || command.status === 'declined'
      requirePermission(current, userId, isReview ? 'review' : 'fulfill')
      const order = next.orders.find(row => row.id === command.orderId)
      if (!order || !transitions[order.status].includes(command.status)) {
        throw new Error('The order has changed. Check its current status before continuing.')
      }
      if (isReview && userId === order.requestedBy) throw new Error('Another reviewer must decide this request.')
      const note = shortText(command.note ?? '')
      if (command.status === 'declined' && !note) throw new Error('Enter a reason for the requester.')
      order.status = command.status
      order.history.push({ status: command.status, at, actorId: userId, ...(note ? { note } : {}) })
      if (command.status === 'issued') order.poId = order.id.replace('REQ-', 'PO-')
      const message = (order.poId ?? order.id) + ' was ' + command.status + '.'
      notify(next, order.requestedBy, message, at, order.id)
      if (command.status === 'issued' || command.status === 'received') {
        notifyTeam(next, 'review', message, at, order.id, order.requestedBy)
      }
      break
    }
    case 'prefer': {
      requirePermission(current, userId, 'request')
      if (!suppliers.some(row => row.id === command.supplierId)) throw new Error('Unknown supplier.')
      next.preferred = next.preferred.filter(id => id !== command.supplierId)
      if (command.preferred) next.preferred.push(command.supplierId)
      break
    }
    case 'removeRole': {
      requirePermission(current, userId, 'admin')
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
      requirePermission(current, userId, 'admin')
      const existing = command.type === 'editRole' ? findRole(next, command.roleId) : undefined
      if (command.type === 'editRole' && !existing) throw new Error('Select an existing role.')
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
        next.customRoles.push({ id: `custom-${crypto.randomUUID()}`, name, permissions })
      }
      break
    }
    case 'addUser': {
      requirePermission(current, userId, 'admin')
      const name = command.name?.trim().replace(/\s+/g, ' ')
      if (!name || name.length > 100) throw new Error('Enter a full name of up to 100 characters.')
      const email = command.email.trim().toLowerCase()
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Enter a valid email address.')
      }
      if (members.some(user => user.email === email)) throw new Error('This email is already in the workspace.')
      const role = findRole(current, command.role)
      if (!role) throw new Error('Select a workspace role.')
      const grants = validatePermissions(role.permissions, command.permissions, role.id === 'admin')
      const id = crypto.randomUUID()
      next.users.push({ id, name, email, role: role.id, title: role.name })
      next.grants[id] = grants
      break
    }
    case 'removeUser':
    case 'permissions': {
      requirePermission(current, userId, 'admin')
      const target = members.find(user => user.id === command.userId)
      if (!target) throw new Error('This user is no longer in the workspace.')
      if (command.type === 'removeUser') {
        if (target.id === userId) throw new Error('You cannot remove your own account.')
        delete next.grants[target.id]
        break
      }
      if (target.role === 'admin') throw new Error('Workspace administrator access is fixed.')
      const role = findRole(current, command.role ?? target.role)
      if (!role || role.id === 'admin') throw new Error('Select a non-administrator role.')
      next.grants[target.id] = validatePermissions(role.permissions, command.permissions)
      const updated = next.users.find(user => user.id === target.id)!
      updated.role = role.id
      updated.title = role.name
      notify(next, target.id, 'Your workspace permissions have been updated.', at)
      break
    }
    case 'read': {
      const notification = next.notifications.find(row => row.id === command.notificationId && row.userId === userId)
      if (!notification) throw new Error('Notification unavailable for this profile.')
      notification.read = true
      break
    }
    case 'financing': {
      requirePermission(current, userId, 'funding')
      const { lenders } = getFinance(current, userId)
      const lender = lenders.find(row => row.id === command.lenderId)
      if (!lender) throw new Error('Select an available facility.')
      const pendingCents = next.financing.filter(row => row.lenderId === lender.id)
        .reduce((sum, row) => sum + row.amountCents, 0)
      const available = lender.limitCents - lender.balanceCents - pendingCents
      if (!Number.isSafeInteger(command.amountCents) || command.amountCents < 1 || command.amountCents > available) {
        throw new Error('Choose a positive amount within the remaining facility availability.')
      }
      const purpose = shortText(command.purpose)
      if (!purpose) throw new Error('Describe the purpose of this request.')
      const id = 'FIN-' + (201 + next.financing.length)
      next.financing.unshift({ id, lenderId: lender.id, amountCents: command.amountCents, purpose,
        requestedBy: userId, createdAt: at, status: 'requested' })
      notifyTeam(next, 'funding', id + ' financing request was recorded in the demo.', at)
      break
    }
  }
  return next
}
