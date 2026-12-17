import { createDefaultRoles, initialUserGrants, rolePermissions, seedUsers } from './access.js'
import { quotes } from './catalog.js'
import type { DemoState, Order, OrderEvent, OrderStatus } from './types.js'

function seedOrder(sequence: number, quoteId: string, quantity: number, note: string, history: OrderEvent[]): Order {
  const quote = quotes.find(row => row.id === quoteId)!
  const hasPo = history.some(event => event.status === 'issued')
  return {
    id: 'REQ-' + sequence, ...(hasPo ? { poId: 'PO-' + sequence } : {}),
    materialId: quote.materialId, supplierId: quote.supplierId, quantity,
    unitCents: quote.unitCents, leadDays: quote.leadDays, terms: quote.terms,
    requestedBy: 'ops', note, status: history[history.length - 1].status,
    createdAt: history[0].at, history,
  }
}

function event(status: OrderStatus, at: string, actorId = 'ops'): OrderEvent {
  return { status, actorId, at: at + 'Z' }
}

export function createSeed(): DemoState {
  return {
    version: 1,
    accent: 'Neutral',
    workspaceModel: null,
    agentModelChoices: {},
    agentEffortChoices: {},
    skills: [],
    users: structuredClone(seedUsers),
    defaultRoles: createDefaultRoles(),
    customRoles: [],
    preferred: ['nox', 'alro'],
    grants: Object.fromEntries(seedUsers.map(user => [user.id, initialUserGrants({id: user.role, permissions: rolePermissions[user.role]})])),
    orders: [
      seedOrder(1043, 'ss-tube-alro', 500, 'Square stock for the fixture cell.', [
        event('pending', '2026-12-09T13:20:00'),
      ]),
      seedOrder(1042, 'hr-sheet-ryerson', 1500, 'Housing blanks for the next production run.', [
        event('pending', '2026-12-07T14:00:00'), event('approved', '2026-12-07T16:30:00', 'finance'),
        event('issued', '2026-12-08T13:00:00'),
      ]),
      seedOrder(1041, 'al-plate-nox', 1000, 'Machine base plates for Line 2.', [
        event('pending', '2026-12-04T13:00:00'), event('approved', '2026-12-04T19:30:00', 'finance'),
        event('issued', '2026-12-07T14:10:00'), event('shipped', '2026-12-08T17:00:00'),
      ]),
    ],
    notifications: [
      { id: 'seed-finance', kind: 'review', userId: 'finance', message: 'REQ-1043 is ready for finance review.', orderId: 'REQ-1043', createdAt: '2026-12-09T13:20:00Z', read: false },
      { id: 'seed-ops', kind: 'order', userId: 'ops', message: 'PO-1041 has shipped.', orderId: 'REQ-1041', createdAt: '2026-12-08T17:00:00Z', read: false },
      { id: 'seed-admin', kind: 'review', userId: 'admin', message: 'REQ-1043 is ready for finance review.', orderId: 'REQ-1043', createdAt: '2026-12-09T13:20:00Z', read: false },
    ],
    financing: [],
  }
}
