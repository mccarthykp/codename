import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, can, createRepository, createSeed, getFinance, materials, quotes, suppliers, workspaceUsers, workspaceRoles, rolePermissions } from '../.test-build/index.js'

const request = { type: 'request', quoteId: 'al-plate-nox', quantity: 1000, note: 'Base plates' }
const initial = createSeed()
const decide = (orderId, status) => ({ type: 'transition', orderId, status })

test('custom roles limit grants independently for new and existing users', () => {
  const add = {type: 'addRole', name: '  Purchasing   lead ', permissions: ['request', 'finance', 'review']}
  for (const actor of ['finance', 'ops']) assert.throws(() => applyCommand(initial, actor, add))
  for (const name of [' ', 'x'.repeat(61), ' Finance ', 'operations', 'WORKSPACE ADMIN']) {
    assert.throws(() => applyCommand(initial, 'admin', {...add, name}))
  }
  for (const permissions of [['review'], ['funding'], ['admin'], ['unknown']]) {
    assert.throws(() => applyCommand(initial, 'admin', {...add, permissions}))
  }
  const state = applyCommand(initial, 'admin', add)
  const role = state.customRoles[0]
  assert.equal(role.name, 'Purchasing lead')
  assert.throws(() => applyCommand(state, 'admin', {...add, name: 'purchasing LEAD'}))
  const user = {type: 'addUser', name: 'Jordan Lee', email: 'jordan@example.com', role: role.id, permissions: []}
  const added = applyCommand(state, 'admin', user)
  const person = added.users.at(-1)
  assert.equal(person.title, role.name)
  assert.equal(can(added, person.id, 'request'), false)
  const edit = {type: 'permissions', userId: 'ops', role: role.id, permissions: ['finance', 'review']}
  for (const permissions of [['fulfill'], ['finance', 'funding'], ['review'], ['admin']]) {
    assert.throws(() => applyCommand(state, 'admin', {...user, permissions}))
    assert.throws(() => applyCommand(state, 'admin', {...edit, permissions}))
  }
  assert.throws(() => applyCommand(added, 'ops', edit))
  assert.throws(() => applyCommand(added, 'admin', {...edit, userId: 'admin'}))
  const changed = applyCommand(added, 'admin', edit)
  assert.equal(changed.users[0].title, role.name)
  assert.equal(can(changed, 'ops', 'fulfill'), false)
  assert.equal(can(changed, 'ops', 'review'), true)
  assert.equal(can(changed, person.id, 'review'), false)
  assert.throws(() => applyCommand(changed, 'ops', request))
  const granted = applyCommand(changed, 'admin', {type: 'permissions', userId: person.id, permissions: ['request']})
  assert.equal(applyCommand(granted, person.id, request).orders[0].requestedBy, person.id)
  assert.throws(() => applyCommand(granted, person.id, add))
})

test('role edits and removal preserve membership and never expand grants', () => {
  const created = applyCommand(initial, 'admin', {type: 'addRole', name: 'Buyer', permissions: ['request', 'finance']})
  const role = created.customRoles[0].id
  const assign = {type: 'permissions', role, userId: 'ops', permissions: ['request', 'finance']}
  const one = applyCommand(created, 'admin', assign)
  const both = applyCommand(one, 'admin', {...assign, userId: 'finance', permissions: []})
  const edit = {type: 'editRole', roleId: role, name: '  Buyer  II ', permissions: ['request', 'fulfill']}
  const remove = {type: 'removeRole', roleId: role}
  for (const command of [edit, remove]) {
    assert.throws(() => applyCommand(both, 'finance', command))
    for (const roleId of ['admin', 'custom-missing']) {
      assert.throws(() => applyCommand(both, 'admin', {...command, roleId}))
    }
  }
  for (const invalid of [{name: ' '}, {name: 'finance'}, {permissions: ['admin']}, {permissions: ['funding']}]) {
    assert.throws(() => applyCommand(both, 'admin', {...edit, ...invalid}))
  }
  const edited = applyCommand(both, 'admin', edit)
  assert.equal(edited.customRoles[0].id, role)
  assert.equal(edited.users[0].title, 'Buyer II')
  assert.equal(edited.users[1].title, 'Buyer II')
  assert.deepEqual(edited.grants.ops, ['request'])
  assert.deepEqual(edited.grants.finance, [])
  assert.throws(() => getFinance(edited, 'ops'))
  assert.throws(() => applyCommand(edited, 'admin', remove), /Reassign all users/)
  const departed = applyCommand(edited, 'admin', {type: 'removeUser', userId: 'finance'})
  assert.throws(() => applyCommand(departed, 'admin', remove), /Reassign all users/)
  const reassigned = applyCommand(departed, 'admin', {type: 'permissions', userId: 'ops', role: 'operations', permissions: ['request']})
  const removed = applyCommand(reassigned, 'admin', remove)
  assert.equal(removed.customRoles.length, 0)
  assert.equal(removed.users[0].role, 'operations')
  assert.deepEqual(removed.grants.ops, ['request'])
  assert.equal(removed.grants.finance, undefined)
  assert.deepEqual(removed.orders, initial.orders)
  const empty = applyCommand(created, 'admin', remove)
  assert.deepEqual(empty, initial)
})

test('default role edits are workspace-specific and preserve only allowed grants', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const second = createRepository(port)
  const edit = {type: 'editRole', roleId: 'operations', name: 'Purchasing', permissions: ['request', 'finance']}
  await assert.rejects(repo.execute('finance', edit))
  await assert.rejects(repo.execute('admin', {...edit, roleId: 'admin'}), /cannot be edited/)
  await assert.rejects(repo.execute('admin', {...edit, name: ' Finance '}), /already exists/)
  await assert.rejects(repo.execute('admin', {...edit, permissions: ['admin']}))
  await repo.execute('admin', edit)
  await repo.execute('admin', {...edit, roleId: 'finance', name: 'Accounting', permissions: ['finance', 'fulfill']})
  port.flush()
  const saved = createRepository(port).getSnapshot()
  assert.deepEqual(second.getSnapshot(), saved)
  assert.deepEqual(workspaceRoles(saved).map(role => role.name), ['Purchasing', 'Accounting', 'Workspace admin'])
  assert.deepEqual(saved.users.map(user => user.title), ['Purchasing', 'Accounting', 'Workspace admin'])
  assert.deepEqual(saved.grants.ops, ['request'])
  assert.deepEqual(saved.grants.finance, ['finance'])
  assert.equal(can(saved, 'ops', 'finance'), false)
  assert.equal(can(saved, 'finance', 'review'), false)
  assert.deepEqual(createSeed(), initial)
  assert.deepEqual(workspaceRoles(initial).map(role => role.name), ['Operations', 'Finance', 'Workspace admin'])
  await repo.execute('admin', {type: 'permissions', userId: 'ops', role: 'finance', permissions: []})
  await repo.execute('admin', {type: 'removeRole', roleId: 'operations'})
  await assert.rejects(repo.execute('admin', edit), /existing role/)
})

test('upgrading a workspace preserves deleted defaults and custom roles', async () => {
  const reassigned = applyCommand(initial, 'admin', {type: 'permissions', userId: 'finance', role: 'operations', permissions: []})
  const prior = applyCommand(reassigned, 'admin', {type: 'removeRole', roleId: 'finance'})
  delete prior.defaultRoles
  prior.removedDefaultRoles = ['finance']
  prior.customRoles = [{id: 'custom-buyer', name: 'Buyer', permissions: ['request']}]
  const port = sharedStorage()
  port.write(JSON.stringify(prior))
  const repo = createRepository(port)
  await repo.execute('admin', {type: 'editRole', roleId: 'operations', name: 'Warehouse', permissions: ['fulfill']})
  const saved = createRepository(port).getSnapshot()
  assert.deepEqual(workspaceRoles(saved).map(role => role.name), ['Warehouse', 'Workspace admin', 'Buyer'])
  assert.deepEqual(saved.customRoles, prior.customRoles)
  assert.deepEqual(saved.users.map(user => user.title), ['Warehouse', 'Warehouse', 'Workspace admin'])
})

test('default roles can be removed across tabs except Workspace admin', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const second = createRepository(port)
  const remove = {type: 'removeRole', roleId: 'operations'}
  await assert.rejects(repo.execute('ops', remove))
  await assert.rejects(repo.execute('admin', {...remove, roleId: 'admin'}), /cannot be removed/)
  await assert.rejects(repo.execute('admin', remove), /Reassign all users/)
  await repo.execute('admin', {type: 'permissions', userId: 'ops', role: 'finance', permissions: []})
  await repo.execute('admin', remove)
  port.flush()
  const state = second.getSnapshot()
  assert.deepEqual(workspaceRoles(state).map(role => role.id), ['finance', 'admin'])
  assert.equal(state.users[0].role, 'finance')
  assert.deepEqual(state.grants.ops, [])
  assert.equal(can(state, 'ops', 'finance'), false)
  await assert.rejects(repo.execute('admin', remove))
  await assert.rejects(repo.execute('admin', {type: 'permissions', userId: 'ops', role: 'operations', permissions: []}))
  await assert.rejects(repo.execute('admin', {type: 'addUser', name: 'Morgan Lee', email: 'm@example.com', role: 'operations', permissions: []}))
  await repo.execute('admin', {type: 'addRole', name: 'Purchasing', permissions: ['finance']})
  const role = repo.getSnapshot().customRoles[0]
  await repo.execute('admin', {type: 'permissions', userId: 'finance', role: role.id, permissions: ['finance']})
  await repo.execute('admin', {type: 'permissions', userId: 'ops', role: role.id, permissions: []})
  await repo.execute('admin', {type: 'removeRole', roleId: 'finance'})
  const saved = createRepository(port).getSnapshot()
  assert.deepEqual(workspaceRoles(saved).map(item => item.id), ['admin', role.id])
  assert.deepEqual(saved.grants.finance, ['finance'])
  assert.deepEqual(saved.grants.ops, [])
  assert.equal(can(saved, 'admin', 'admin'), true)
  assert.deepEqual(saved.orders, initial.orders)
})

test('previous workspaces use current role names and share custom roles across tabs', async () => {
  const prior = createSeed()
  delete prior.defaultRoles
  delete prior.customRoles
  prior.users[0].title = 'Operations manager'
  prior.users[1].title = 'Finance manager'
  const port = sharedStorage()
  port.write(JSON.stringify(prior))
  const first = createRepository(port)
  const second = createRepository(port)
  assert.deepEqual(first.getSnapshot().users.map(user => user.title), ['Operations', 'Finance', 'Workspace admin'])
  await first.execute('admin', {type: 'addRole', name: 'Observer', permissions: []})
  port.flush()
  const role = second.getSnapshot().customRoles[0]
  assert.equal(role.name, 'Observer')
  await second.execute('admin', {type: 'permissions', userId: 'finance', role: role.id, permissions: []})
  const restored = createRepository(port).getSnapshot()
  assert.equal(restored.users[1].title, 'Observer')
  assert.equal(can(restored, 'finance', 'finance'), false)
  assert.deepEqual(restored.orders, prior.orders)
})

test('add user validates membership, email, role limits and fixed admin access', () => {
  const add = { type: 'addUser', name: ' Avery   Jones ', email: ' Avery.Jones@example.com ', role: 'finance', permissions: ['finance'] }
  assert.throws(() => applyCommand(initial, 'ops', add))
  for (const invalid of [{name: '  '}, {name: 'a'.repeat(101)}, {email: 'bad'}, {role: 'unknown'}, {permissions: ['request']}, {permissions: ['review']}, {role: 'admin'}]) {
    assert.throws(() => applyCommand(initial, 'admin', {...add, ...invalid}))
  }
  const state = applyCommand(initial, 'admin', add)
  const person = workspaceUsers(state).at(-1)
  assert.equal(person.name, 'Avery Jones')
  assert.equal(person.email, 'avery.jones@example.com')
  assert.equal(can(state, person.id, 'finance'), true)
  assert.equal(can(state, person.id, 'review'), false)
  assert.throws(() => applyCommand(state, 'admin', {...add, email: person.email}), /already/)
  const removed = applyCommand(state, 'admin', {type: 'removeUser', userId: person.id})
  const restored = applyCommand(removed, 'admin', {...add, role: 'admin', permissions: rolePermissions.admin})
  const admin = workspaceUsers(restored).at(-1)
  assert.notEqual(admin.id, person.id)
  assert.equal(can(restored, admin.id, 'admin'), true)
  assert.throws(() => applyCommand(restored, admin.id, {type: 'removeUser', userId: admin.id}))
})

test('adding a user upgrades older workspaces without restoring removed members', async () => {
  const old = applyCommand(initial, 'admin', {type: 'removeUser', userId: 'finance'})
  delete old.users
  const port = sharedStorage()
  port.write(JSON.stringify(old))
  const repo = createRepository(port)
  await repo.execute('admin', {type: 'addUser', name: 'Riley Smith', email: 'new@example.com', role: 'operations', permissions: ['request']})
  const saved = createRepository(port).getSnapshot()
  assert.equal(workspaceUsers(saved).length, 3)
  assert.equal(can(saved, 'finance', 'finance'), false)
  const id = workspaceUsers(saved).at(-1).id
  assert.equal(applyCommand(saved, id, request).orders[0].requestedBy, id)
  assert.deepEqual(saved.orders, initial.orders)
})

test('removal revokes membership without losing history or removing the admin', () => {
  const remove = { type: 'removeUser', userId: 'ops' }
  assert.throws(() => applyCommand(initial, 'finance', remove))
  assert.throws(() => applyCommand(initial, 'admin', { ...remove, userId: 'admin' }))
  const noGrants = applyCommand(initial, 'admin', { type: 'permissions', userId: 'ops', permissions: [] })
  assert.equal(workspaceUsers(noGrants).length, 3)
  const after = applyCommand(initial, 'admin', remove)
  assert.deepEqual(workspaceUsers(after).map(user => user.id), ['finance', 'admin'])
  assert.deepEqual(after.orders, initial.orders)
  assert.equal(can(after, 'ops', 'request'), false)
  assert.throws(() => applyCommand(after, 'ops', request))
  assert.throws(() => applyCommand(after, 'admin', remove))
  assert.throws(() => applyCommand(after, 'admin', { type: 'permissions', userId: 'ops', permissions: ['request'] }))
  const reviewed = applyCommand(after, 'finance', decide('REQ-1043', 'approved'))
  assert.deepEqual(reviewed.notifications, after.notifications)
})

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
