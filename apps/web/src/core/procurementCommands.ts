import { requirePermission } from './access.js'
import { quotes, suppliers } from './catalog.js'
import { newId } from './ids.js'
import { notifyTeam } from './notify.js'
import { shortText } from './requestText.js'
import type { Command, DemoState } from './types.js'

export function applyProcurementCommand(current: DemoState, next: DemoState,
  command: Extract<Command, {type: 'request' | 'prefer'}>, userId: string, now: number, at: string) {
  switch (command.type) {
    case 'request': {
      requirePermission(current, userId, 'request', now)
      const quote = quotes.find(row => row.id === command.quoteId)
      if (!quote) throw new Error('Select an available material quote.')
      if (!Number.isSafeInteger(command.quantity) || command.quantity < quote.minQty || command.quantity > 1_000_000) {
        throw new Error('Enter a whole quantity from ' + quote.minQty + ' to 1,000,000 lb.')
      }
      const id = newId()
      const requestNumber = 'REQ-' + (1041 + next.orders.length)
      next.orders.unshift({
        id, requestNumber, materialId: quote.materialId, supplierId: quote.supplierId, quantity: command.quantity,
        unitCents: quote.unitCents, leadDays: quote.leadDays, terms: quote.terms,
        requestedBy: userId, createdAt: at, note: shortText(command.note), status: 'pending',
        history: [{ status: 'pending', at, actorId: userId }],
      })
      notifyTeam(next, 'review', requestNumber + ' is ready for finance review.', at, {kind: 'review', orderId: id}, userId)
      break
    }
    case 'prefer': {
      requirePermission(current, userId, 'request', now)
      if (!suppliers.some(row => row.id === command.supplierId)) throw new Error('Unknown supplier.')
      next.preferred = next.preferred.filter(id => id !== command.supplierId)
      if (command.preferred) next.preferred.push(command.supplierId)
      break
    }
  }
}
