import { can, requirePermission, rolePermissions, users } from './access.js'
import { quotes, suppliers } from './catalog.js'
import { getFinance } from './finance.js'
import type { Command, DemoState, OrderStatus, Permission } from './types.js'

const transitions: Record<OrderStatus, OrderStatus[]> = {
  pending: ['approved', 'declined'],
  approved: ['issued'],
  issued: ['shipped'],
  shipped: ['received'],
  received: [],
  declined: [],
}

function shortText(value: string): string {
  if (typeof value !== 'string' || value.trim().length > 240) throw new Error('Use up to 240 characters.')
  return value.trim()
}

function notify(state: DemoState, userId: string, message: string, createdAt: string, orderId?: string) {
  const id = 'notice-' + (state.notifications.length + 1)
  state.notifications.unshift({ id, userId, message, createdAt, orderId, read: false })
}

function notifyTeam(state: DemoState, permission: Permission, message: string, at: string, orderId?: string, exceptUserId?: string) {
  for (const user of users) {
    if (user.id !== exceptUserId && can(state, user.id, permission)) notify(state, user.id, message, at, orderId)
  }
}

/** Returns a new snapshot only after the complete command passes validation. */
export function applyCommand(current: DemoState, userId: string, command: Command, at = new Date().toISOString()): DemoState {
  if (!users.some(user => user.id === userId)) throw new Error('Unknown demo profile.')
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
    case 'permissions': {
      requirePermission(current, userId, 'admin')
      const target = users.find(user => user.id === command.userId)
      if (!target || target.role === 'admin') throw new Error('Workspace administrator access is fixed.')
      if (command.permissions.some(permission => !rolePermissions[target.role].includes(permission))) {
        throw new Error('Select permissions available for this role.')
      }
      const grants = new Set(command.permissions)
      if ((grants.has('review') || grants.has('funding')) && !grants.has('finance')) {
        throw new Error('Finance access is required for approvals and financing requests.')
      }
      next.grants[target.id] = [...grants]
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
