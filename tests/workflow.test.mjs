import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, can, createRepository, createSeed, getFinance, materials, quotes, suppliers } from '../.test-build/index.js'

const request = { type: 'request', quoteId: 'al-plate-nox', quantity: 1000, note: 'Base plates' }
const initial = createSeed()
const decide = (orderId, status) => ({ type: 'transition', orderId, status })

test('every material has comparable seeded offers with known suppliers', () => {
  for (const material of materials) {
    const offers = quotes.filter(row => row.materialId === material.id)
    assert.ok(new Set(offers.map(row => row.supplierId)).size >= 2)
    for (const offer of offers) {
      assert.ok(suppliers.some(row => row.id === offer.supplierId))
      assert.ok(Number.isSafeInteger(offer.unitCents) && offer.unitCents > 0)
    }
  }
})

test('request, approval, issue, dispatch and receipt preserve terms and notify each department', () => {
  let state = applyCommand(initial, 'ops', request)
  const id = state.orders[0].id
  assert.equal(initial.orders.length, 3)
  assert.deepEqual(state.orders[0].history.map(row => row.status), ['pending'])
  assert.equal(state.orders[0].unitCents * state.orders[0].quantity, 312000)
  assert.equal(state.orders[0].terms, 'Net 30')
  assert.ok(state.notifications.some(row => row.userId === 'finance' && row.orderId === id))
  state = applyCommand(state, 'finance', decide(id, 'approved'))
  assert.ok(state.notifications.some(row => row.userId === 'ops' && row.orderId === id))
  assert.equal(state.orders[0].poId, undefined)
  for (const status of ['issued', 'shipped', 'received']) state = applyCommand(state, 'ops', decide(id, status))
  assert.equal(state.orders[0].poId, 'PO-1044')
  assert.deepEqual(state.orders[0].history.map(row => row.status), ['pending', 'approved', 'issued', 'shipped', 'received'])
  assert.equal(state.orders[0].unitCents, 312)
  assert.throws(() => applyCommand(state, 'ops', decide(id, 'received')))
})

test('a requester with reviewer access receives each relevant notice once', () => {
  let state = applyCommand(initial, 'admin', request)
  const id = state.orders[0].id
  const recipients = () => state.notifications.filter(row => row.orderId === id)
  assert.deepEqual(recipients().map(row => row.userId), ['finance'])
  state = applyCommand(state, 'finance', decide(id, 'approved'))
  for (const status of ['issued', 'shipped', 'received']) {
    state = applyCommand(state, 'admin', decide(id, status))
    const notices = recipients().filter(row => row.message === 'PO-1044 was ' + status + '.')
    const expected = status === 'shipped' ? ['admin'] : ['admin', 'finance']
    assert.deepEqual(notices.map(row => row.userId).sort(), expected)
  }
})

test('invalid quantities, fabricated quotes, skipped transitions and self-approval are rejected', () => {
  for (const quantity of [0, -1, 249, 250.1, Infinity, NaN, 1000001]) {
    assert.throws(() => applyCommand(initial, 'ops', { ...request, quantity }))
  }
  assert.throws(() => applyCommand(initial, 'ops', { ...request, quoteId: 'unavailable' }))
  assert.throws(() => applyCommand(initial, 'ops', { ...request, note: 'x'.repeat(241) }))
  assert.throws(() => applyCommand(initial, 'ops', decide('REQ-1043', 'issued')))
  const mine = applyCommand(initial, 'admin', request)
  assert.throws(() => applyCommand(mine, 'admin', decide(mine.orders[0].id, 'approved')))
  assert.throws(() => applyCommand(initial, 'finance', decide('REQ-1043', 'declined')), /reason/)
  const declined = applyCommand(initial, 'finance', { ...decide('REQ-1043', 'declined'), note: 'Choose a smaller lot.' })
  assert.equal(declined.orders[0].history.at(-1).note, 'Choose a smaller lot.')
  assert.throws(() => applyCommand(declined, 'ops', decide('REQ-1043', 'issued')))
  assert.throws(() => applyCommand(declined, 'finance', decide('REQ-1043', 'approved')))
})

test('company finance and administrative actions are enforced in the service', () => {
  assert.throws(() => getFinance(initial, 'ops'))
  assert.throws(() => applyCommand(initial, 'ops', decide('REQ-1043', 'approved')))
  assert.throws(() => applyCommand(initial, 'ops', { type: 'permissions', userId: 'ops', permissions: ['finance'] }))
  assert.throws(() => applyCommand(initial, 'admin', { type: 'permissions', userId: 'ops', permissions: ['finance'] }))
  assert.throws(() => applyCommand(initial, 'admin', { type: 'permissions', userId: 'finance', permissions: ['review'] }))
  assert.throws(() => applyCommand(initial, 'admin', { type: 'permissions', userId: 'admin', permissions: [] }))
  const state = applyCommand(initial, 'admin', { type: 'permissions', userId: 'ops', permissions: ['fulfill'] })
  assert.equal(can(state, 'ops', 'request'), false)
  assert.throws(() => applyCommand(state, 'ops', request))
  assert.equal(can(state, 'ops', 'fulfill'), true)
})

test('preferred suppliers are shared and adding the same one twice is idempotent', () => {
  const prefer = { type: 'prefer', supplierId: 'oneal', preferred: true }
  const state = applyCommand(applyCommand(initial, 'ops', prefer), 'ops', prefer)
  assert.equal(state.preferred.filter(id => id === 'oneal').length, 1)
  assert.equal(applyCommand(state, 'ops', { ...prefer, preferred: false }).preferred.includes('oneal'), false)
  assert.throws(() => applyCommand(state, 'finance', prefer))
})

test('a user can acknowledge only their own notification', () => {
  const read = { type: 'read', notificationId: 'seed-ops' }
  assert.throws(() => applyCommand(initial, 'finance', read))
  const state = applyCommand(initial, 'ops', read)
  assert.equal(state.notifications.find(row => row.id === read.notificationId).read, true)
  assert.equal(initial.notifications.find(row => row.id === read.notificationId).read, false)
})

test('a proposed draw reserves headroom without changing debt or working capital', () => {
  const report = getFinance(initial, 'finance')
  assert.equal(report.workingCapitalCents, report.currentAssetsCents - report.currentLiabilitiesCents)
  assert.equal(report.revenueCents, report.revenueByMonth.reduce((sum, row) => sum + row.amountCents, 0))
  const lender = report.lenders[0]
  const draw = { type: 'financing', lenderId: lender.id, amountCents: lender.limitCents - lender.balanceCents, purpose: 'Production stock' }
  for (const amountCents of [0, -1, 3.5, draw.amountCents + 1]) {
    assert.throws(() => applyCommand(initial, 'finance', { ...draw, amountCents }))
  }
  assert.throws(() => applyCommand(initial, 'ops', draw))
  const state = applyCommand(initial, 'finance', draw)
  assert.equal(state.financing[0].status, 'requested')
  assert.equal(state.financing[0].amountCents, draw.amountCents)
  assert.throws(() => applyCommand(state, 'finance', { ...draw, amountCents: 1 }))
  assert.equal(getFinance(state, 'finance').lenders[0].balanceCents, lender.balanceCents)
  const withoutFunding = applyCommand(initial, 'admin', { type: 'permissions', userId: 'finance', permissions: ['finance'] })
  assert.throws(() => applyCommand(withoutFunding, 'finance', draw))
})

// In browsers the same critical section is provided by origin-scoped Web Locks.
function sharedStorage() {
  let value = null
  let tail = Promise.resolve()
  const callbacks = []
  return {
    read: () => value,
    write(raw) { value = raw },
    onChange(callback) { callbacks.push(callback) },
    flush() { for (const callback of callbacks) callback() },
    exclusive(job) {
      const result = tail.then(job)
      tail = result.catch(() => {})
      return result
    },
  }
}

test('serialized writes across repos retain both orders and publish after persistence', async () => {
  const port = sharedStorage()
  const first = createRepository(port)
  const second = createRepository(port)
  let changes = 0
  const unsubscribe = first.subscribe(() => { changes++ })
  await Promise.all([first.execute('ops', request), second.execute('ops', request)])
  port.flush()
  assert.equal(first.getSnapshot().orders.length, initial.orders.length + 2)
  assert.equal(changes, 2)
  assert.deepEqual(first.getSnapshot(), second.getSnapshot())
  assert.deepEqual(createRepository(port).getSnapshot(), second.getSnapshot())
  unsubscribe()
  const [a, b] = await Promise.allSettled([
    first.execute('finance', decide('REQ-1045', 'approved')),
    second.execute('finance', { ...decide('REQ-1045', 'declined'), note: 'Use a smaller lot.' }),
  ])
  assert.deepEqual([a.status, b.status], ['fulfilled', 'rejected'])
  assert.equal(changes, 2)
})

test('a write or decode failure preserves the previous saved data and visible snapshot', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  await repo.execute('ops', request)
  const before = repo.getSnapshot()
  const raw = port.read()
  port.write = () => { throw new Error('Storage is full') }
  await assert.rejects(repo.execute('ops', request), /full/)
  assert.equal(repo.getSnapshot(), before)
  assert.equal(port.read(), raw)
  port.read = () => 'broken json'
  await assert.rejects(repo.execute('ops', request), /could not be read/)
  assert.equal(repo.getSnapshot(), before)
})
