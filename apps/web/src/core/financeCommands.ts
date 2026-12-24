import { requirePermission } from './access.js'
import { getFinance } from './finance.js'
import { newId } from './ids.js'
import { notifyTeam } from './notify.js'
import { shortText } from './requestText.js'
import type { Command, DemoState } from './types.js'

export function applyFinanceCommand(current: DemoState, next: DemoState,
  command: Extract<Command, {type: 'financing'}>, userId: string, now: number, at: string) {
  requirePermission(current, userId, 'funding', now)
  const { lenders } = getFinance(current, userId, now)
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
  const id = newId()
  const requestNumber = 'FIN-' + (201 + next.financing.length)
  next.financing.unshift({ id, requestNumber, lenderId: lender.id, amountCents: command.amountCents, purpose,
    requestedBy: userId, createdAt: at, status: 'requested' })
  notifyTeam(next, 'funding', requestNumber + ' financing request was recorded in the demo.', at, {kind: 'financing', financingId: id})
}
