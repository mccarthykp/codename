import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readModelMenu, readModelSession, readModelSettings } from '../.test-build/modelResponses.js'
import { getPeople } from '../.test-build/people.js'
import { attachmentName, messageText } from '../.test-build/messages.js'
import { noticeSkill, skillSubmissions } from '../.test-build/skills.js'
import { readRelayFiles } from '../.test-build/relayFiles.js'
import { repository } from '../.test-build/repository.js'
import { allowed, ariaShortcut, parseShortcuts, serializeShortcuts, shortcutLabel } from '../.test-build/shortcuts.js'
import { initialUserGrants, modelSession, parseUSD, seatLimit, defaultModelSettings, availableModels, rankedReactions, conversations, elapsed, relayClock, relayListClock, availableSkills, feedbackSkill, matchesSkillStart, searchSkills, applyCommand, can, canUseAgent, permissionSource, createRepository, createSeed, getFinance, materials, quotes, suppliers, workspaceUsers, workspaceRoles, rolePermissions } from '../.test-build/index.js'

const request = { type: 'request', quoteId: 'al-plate-nox', quantity: 1000, note: 'Base plates' }
const initial = createSeed()
const decide = (orderId, status) => ({ type: 'transition', orderId, status })

test('new records use UUIDv7 while order and financing references remain display-only', () => {
  const uuid7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  const added = applyCommand(initial,'admin',{type:'addUser', name:'Sam', email:'sam@shop.example', role:'operations', permissions:[]})
  assert.match(added.users.at(-1).id, uuid7)
  const skilled = applyCommand(agentSeed(), 'ops', {type:'saveSkill', name:'Example', instructions:'Check the order.'})
  assert.match(skilled.skills[0].id, uuid7)
  const ordered = applyCommand(added,'ops',request)
  const order = ordered.orders[0]
  assert.match(order.id, uuid7)
  assert.equal(order.requestNumber, 'REQ-1044')
  const review = ordered.notifications.find(item => item.kind === 'review')
  assert.match(review.id.slice('notice-'.length), uuid7)
  assert.equal(review.orderId, order.id)
  assert.match(review.message, /^REQ-1044 /)
  assert.throws(() => applyCommand(ordered,'finance',decide(order.requestNumber,'approved')))
  const approved = applyCommand(ordered,'finance',decide(order.id,'approved'))
  const issued = applyCommand(approved,'ops',decide(order.id,'issued'))
  assert.equal(issued.orders[0].poId, 'PO-1044')
  assert.equal(issued.orders[0].id, order.id)
  const financed = applyCommand(issued,'finance',{type:'financing', lenderId:'foundry-bank', amountCents:100, purpose:'Materials'})
  assert.match(financed.financing[0].id, uuid7)
  assert.equal(financed.financing[0].requestNumber, 'FIN-201')
  assert.equal(financed.notifications[0].financingId, financed.financing[0].id)
})

test('workspace chat stores one private event and limits read actions to its recipient', () => {
  const post = {type:'sendMessage', recipientId:'finance', message:'  Review this?  '}
  const state = applyCommand(initial, 'ops', post)
  const [message] = state.notifications
  assert.equal(message.kind, 'chat')
  assert.equal(message.message, 'Review this?')
  assert.equal(message.senderId, 'ops')
  assert.equal(message.userId, 'finance')
  assert.equal(message.read, false)
  assert.equal(initial.notifications.length, 0)
  for (const actor of ['admin', 'ops']) {
    assert.throws(() => applyCommand(state, actor, {type:'read', notificationId:message.id}), /unavailable/)
  }
  for (const change of [{recipientId:'ops'}, {recipientId:'someone'}, {message:'    '}, {message:'x'.repeat(8001)}]) {
    assert.throws(() => applyCommand(initial, 'ops', {...post, ...change}))
  }
  const removed = applyCommand(state, 'admin', {type:'removeUser', userId:'finance'})
  assert.throws(() => applyCommand(removed, 'ops', post))
  assert.throws(() => applyCommand(removed, 'finance', {...post, recipientId:'ops'}))
})

const createGroup = groupId => ({type:'createChatGroup',groupId,memberIds:['finance','admin']})

test('a new Relay group starts independently from direct messages, attachments, replies and read receipts', () => {
  const post = {type:'sendMessage',recipientId:'finance',message:'Review',attachments:[crypto.randomUUID()]}
  const direct = applyCommand(initial,'ops',post)
  const [root] = direct.notifications
  const replied = applyCommand(direct,'finance',{type:'sendMessage',recipientId:'ops',message:'Agreed',replyTo:root.id})
  const groupId = 'group:' + crypto.randomUUID()
  const create = createGroup(groupId)
  for (const memberIds of [null,[],['finance'],['finance','finance'],['ops','finance'],['admin','unknown']]) {
    assert.throws(() => applyCommand(replied,'ops',{...create,memberIds}))
  }
  assert.throws(() => applyCommand(replied,'ops',{...create,groupId:'finance'}))
  assert.throws(() => applyCommand(replied,'ops',{type:'addChatMember',peer:'finance',groupId,memberId:'admin'}))
  const group = applyCommand(replied,'ops',create)
  assert.throws(() => applyCommand(group,'ops',create))
  const [event,...unchanged] = group.notifications
  assert.deepEqual(unchanged,replied.notifications)
  assert.equal(event.groupId,groupId)
  assert.equal(event.userId,groupId)
  assert.equal(event.createdGroup,true)
  assert.equal(event.message,'Created the group')
  assert.deepEqual(event.participants,['ops','finance','admin'])
  assert.deepEqual(event.readBy,['ops'])
  const send = {type:'sendMessage',recipientId:groupId,message:'Welcome'}
  for (const command of [
    {...send,replyTo:root.id},{...send,replyTo:event.id},{type:'editMessage',messageId:event.id,message:'Changed'},
    {type:'deleteMessage',messageId:event.id},{type:'toggleReaction',messageId:event.id,emoji:'👍'},
  ]) assert.throws(() => applyCommand(group,'ops',command))

  const posted = applyCommand(group,'admin',send)
  const [message] = posted.notifications
  assert.equal(message.userId,groupId)
  assert.deepEqual(message.readBy,['admin'])
  assert.throws(() => applyCommand(posted,'ops',{...post,replyTo:message.id}))
  const read = applyCommand(posted,'finance',{type:'readMany',notificationIds:[message.id,event.id]})
  assert.deepEqual(read.notifications[0].readBy,['admin','finance'])
  assert.deepEqual(read.notifications[1].readBy,['ops','finance'])
  assert.deepEqual(posted.notifications[0].readBy,['admin'])
  const reaction = applyCommand(read,'finance',{type:'toggleReaction',messageId:message.id,emoji:'👍'})
  assert.deepEqual(reaction.notifications[0].reactions,{'👍':['finance']})
  const edited = applyCommand(reaction,'admin',{type:'editMessage',messageId:message.id,message:'Changed'})
  assert.equal(edited.notifications[0].message,'Changed')
  const removed = applyCommand(edited,'admin',{type:'deleteMessage',messageId:message.id})
  assert.deepEqual(removed.notifications[0].readBy,event.participants)
  assert.equal(removed.notifications[0].groupId,groupId)
  assert.deepEqual(removed.notifications.slice(2),replied.notifications)
  const separate = applyCommand(removed,'ops',createGroup('group:' + crypto.randomUUID()))
  assert.notEqual(separate.notifications[0].groupId,groupId)
  assert.deepEqual(separate.notifications.slice(1),removed.notifications)
})

test('Relay group membership is checked for each operation, including later additions and empty chats', () => {
  const state = applyCommand(initial,'admin',{type:'addUser',name:'Sam',email:'sam@shop.example',role:'operations',permissions:[]})
  const memberId = state.users.at(-1).id
  const groupId = 'group:' + crypto.randomUUID()
  const group = applyCommand(state,'ops',createGroup(groupId))
  assert.equal(group.notifications.length,1)
  const send = {type:'sendMessage',recipientId:groupId,message:'Team only'}
  const posted = applyCommand(group,'finance',send)
  const messageId = posted.notifications[0].id
  const invite = {type:'addChatMember',groupId,memberId}
  for (const change of [{memberId:'ops'},{memberId:'finance'},{memberId:'absent'},{groupId:'finance'}]) {
    assert.throws(() => applyCommand(posted,'ops',{...invite,...change}))
  }
  for (const command of [send, {...invite,memberId:'ops'}, {type:'readMany',notificationIds:[messageId]},
    {type:'toggleReaction',messageId,emoji:'👍'}, {type:'editMessage',messageId,message:'Different'},
    {type:'deleteMessage',messageId}]) assert.throws(() => applyCommand(posted,memberId,command))
  const joined = applyCommand(posted,'admin',invite)
  assert.equal(joined.notifications[0].addedId,memberId)
  assert.deepEqual(joined.notifications[0].readBy,joined.notifications[0].participants)
  assert.deepEqual(joined.notifications[1].readBy,['finance',memberId])
  assert.deepEqual(joined.notifications[1].participants,['ops','finance','admin',memberId])
  assert.throws(() => applyCommand(joined,'admin',invite))
  const reply = applyCommand(joined,memberId,{...send,replyTo:messageId})
  assert.equal(reply.notifications[0].senderId,memberId)
  const revoked = applyCommand(reply,'admin',{type:'removeUser',userId:memberId})
  assert.throws(() => applyCommand(revoked,memberId,send))
  assert.throws(() => applyCommand(revoked,'ops',invite))
  assert.throws(() => applyCommand(revoked,'ops',send), /archived/)
  assert.throws(() => applyCommand(revoked,'ops',{type:'renameChat',groupId,name:'Renamed'}), /archived/)
  assert.throws(() => applyCommand(revoked,memberId,{type:'leaveChat',groupId}), /workspace/)
  const left = applyCommand(revoked,'admin',{type:'leaveChat',groupId})
  assert.deepEqual(left.notifications[0].participants,['ops','finance',memberId])
  const active = applyCommand(revoked,'finance',{type:'removeChatMember',groupId,memberId})
  assert.deepEqual(applyCommand(active,'ops',send).notifications[0].participants,['ops','finance','admin'])
})

test('Relay members share one validated conversation name without changing unread messages or history', () => {
  const state = applyCommand(initial,'admin',{type:'addUser',name:'Sam',email:'sam@shop.example',role:'operations',permissions:[]})
  const memberId = state.users.at(-1).id
  const groupId = 'group:' + crypto.randomUUID()
  const group = applyCommand(state,'ops',createGroup(groupId))
  const row = (snapshot, viewer) => {
    const received = snapshot.notifications.filter(n => n.groupId === groupId && n.senderId !== viewer)
      .map(n => ({...n,userId:viewer,read:n.readBy.includes(viewer)}))
    return conversations(snapshot,viewer,received,snapshot.notifications).get(groupId)
  }
  const original = row(group,'ops')
  assert.equal(original.customName,undefined)
  assert.equal(original.groupName,'Kyle McCarthy, Kevin McCarthy')
  const rename = {type:'renameChat',groupId,name:'  New team  '}
  for (const name of [null,'  ','a\nb','\tName','a\u202Eb','a\u2028b','a\u2029b','🌍'.repeat(81)]) {
    assert.throws(() => applyCommand(group,'finance',{...rename,name}))
  }
  const named = applyCommand(group,'finance',rename)
  assert.deepEqual(named.notifications.map(n => n.id),group.notifications.map(n => n.id))
  for (const viewer of ['ops','finance','admin']) {
    assert.equal(row(named,viewer).groupName,'New team')
    assert.equal(row(named,viewer).customName,'New team')
    assert.deepEqual(row(named,viewer).unread,row(group,viewer).unread)
  }
  assert.equal(row(named,memberId),undefined)
  assert.throws(() => applyCommand(named,memberId,rename), /unavailable/)
  const sent = applyCommand(named,'ops',{type:'sendMessage',recipientId:groupId,message:'Hello'})
  assert.equal(sent.notifications[0].groupName,'New team')
  const deleted = applyCommand(sent,'ops',{type:'deleteMessage',messageId:sent.notifications[0].id})
  const joined = applyCommand(deleted,'admin',{type:'addChatMember',memberId,groupId})
  assert.equal(row(joined,memberId).groupName,'New team')
  const updated = applyCommand(joined,memberId,{...rename,name:'🌍'.repeat(80)})
  assert.equal(row(updated,'ops').groupName,'🌍'.repeat(80))
})

test('leaving or removing preserves a private, read-only snapshot and at least three current participants', async t => {
  const state = applyCommand(initial,'admin',{type:'addUser',name:'Sam',email:'sam@shop.example',role:'operations',permissions:[]})
  const sam = state.users.at(-1).id
  const groupId = 'group:' + crypto.randomUUID()
  const group = applyCommand(state,'ops',{...createGroup(groupId),memberIds:['finance','admin',sam]})
  const send = {type:'sendMessage',recipientId:groupId,message:'First',attachments:[crypto.randomUUID()]}
  const first = applyCommand(group,'ops',send)
  const messageId = first.notifications[0].id
  const second = applyCommand(first,'finance',{...send,message:'Second',replyTo:messageId,attachments:[crypto.randomUUID()]})
  const reply = second.notifications[0]
  const rename = {type:'renameChat',groupId,name:'Weekly'}
  const named = applyCommand(second,'admin',rename)
  const remove = {type:'removeChatMember',groupId,memberId:'ops'}
  const leave = {type:'leaveChat',groupId}
  assert.throws(() => applyCommand(named,'ops',remove), /another member/)
  assert.throws(() => applyCommand(named,'finance',{...remove,memberId:'absent'}))
  const left = applyCommand(named,sam,remove)
  assert.deepEqual(left,applyCommand(named,'ops',leave))
  assert.equal(left.notifications.length,named.notifications.length)
  for (const entry of left.notifications) {
    assert.deepEqual(entry.participants,['finance','admin',sam])
    assert.ok(!entry.readBy.includes('ops'))
  }
  const archive = left.leftChats.ops
  assert.equal(conversations(left,'ops',left.notifications,left.notifications).has(groupId),false)
  assert.equal(conversations(left,'finance',archive,archive).has(groupId),false)
  const history = conversations(left,'ops',archive,archive).get(groupId)
  assert.equal(history.left,true)
  assert.equal(history.active,false)
  assert.equal(history.groupName,'Weekly')
  assert.deepEqual(history.unread,[])
  assert.deepEqual(history.participants,['finance','admin',sam])
  assert.deepEqual(history.messages.map(n => n.message),['You created the group','First','Second'])
  assert.ok(archive.every(n => n.left && n.read))
  const invite = {type:'addChatMember',memberId:'ops',groupId}
  assert.throws(() => applyCommand(left,'finance',leave), /three members/)
  assert.throws(() => applyCommand(left,'finance',{...remove,memberId:'admin'}), /three members/)
  // The second tab still sees the old group when it submits its commands.
  const port = sharedStorage()
  port.write(JSON.stringify(named))
  const stale = createRepository(port)
  await createRepository(port).execute(sam,remove)
  for (const command of [send,invite,leave,rename,{...remove,memberId:'finance'},
    {type:'read',notificationId:reply.id},{type:'toggleReaction',messageId,emoji:'👍'},
    {type:'editMessage',messageId,message:'Changed'},{type:'deleteMessage',messageId}]) {
    await assert.rejects(stale.execute('ops',command))
  }
  const deleted = applyCommand(left,'finance',{type:'deleteMessage',messageId:reply.id})
  const renamed = applyCommand(deleted,'finance',{...rename,name:'Monthly'})
  const posted = applyCommand(renamed,'finance',{...send,message:'Later',attachments:[crypto.randomUUID()]})
  const restored = createRepository(port).getSnapshot()
  assert.deepEqual(restored.leftChats.ops,archive)
  assert.equal(posted.leftChats.ops,archive)
  assert.deepEqual(archive[0].attachments,reply.attachments)
  assert.equal(archive[0].message,'Second')
  assert.equal(archive[0].groupName,'Weekly')
  t.mock.method(repository,'getSnapshot',() => posted)
  assert.deepEqual(await readRelayFiles('ops',posted.notifications[0]),[])
  assert.deepEqual(await readRelayFiles('finance',reply),[])
  const rejoined = applyCommand(posted,'admin',invite)
  assert.equal(rejoined.leftChats.ops.length,0)
  assert.equal(rejoined.notifications[0].groupName,'Monthly')
  assert.deepEqual(rejoined.notifications[0].readBy,rejoined.notifications[0].participants)
  for (const n of rejoined.notifications.slice(1)) {
    assert.equal(n.readBy.filter(id => id === 'ops').length,1)
  }
})

test('Relay edits and deletions are sender-only and preserve a conversation without exposing deleted text', () => {
  const sent = applyCommand(initial,'ops',{type:'sendMessage',recipientId:'finance',message:'Original'})
  const [root] = sent.notifications
  const edit = {type:'editMessage',messageId:root.id,message:'Updated'}
  const remove = {type:'deleteMessage',messageId:root.id}
  for (const actor of ['finance','admin']) {
    assert.throws(() => applyCommand(sent,actor,edit),/sender/)
    assert.throws(() => applyCommand(sent,actor,remove),/sender/)
  }
  for (const message of ['   ','x'.repeat(8001)]) assert.throws(() => applyCommand(sent,'ops',{...edit,message}))
  const edited = applyCommand(sent,'ops',edit)
  assert.deepEqual(edited.notifications[0],{...root,message:'Updated',edited:true})
  const reply = applyCommand(edited,'finance',{type:'sendMessage',recipientId:'ops',replyTo:root.id,message:'Confirmed'})
  const deleted = applyCommand(reply,'ops',remove)
  const thread = s => conversations(s,'ops',s.notifications,s.notifications).get('finance').messages
  assert.deepEqual(thread(deleted).map(n => n.message),['Message deleted','Confirmed'])
  assert.equal(deleted.notifications[1].read,true)
  assert.throws(() => applyCommand(deleted,'ops',edit),/sender/)
  assert.throws(() => applyCommand(deleted,'finance',{type:'toggleReaction',messageId:root.id,emoji:'👍'}))
  const cleared = applyCommand(deleted,'finance',{...remove,messageId:reply.notifications[0].id})
  assert.deepEqual(thread(cleared),[])
  const react = {type:'toggleReaction',messageId:root.id,emoji:'👍'}
  const reacted = applyCommand(sent,'finance',react)
  const frozen = applyCommand(reacted,'ops',remove)
  assert.deepEqual(thread(frozen).map(m => m.reactions),[{'👍':['finance']}])
  assert.throws(() => applyCommand(frozen,'finance',react))
  assert.throws(() => applyCommand(frozen,'ops',{...react,emoji:'❤️'}))
  const child = reply.notifications[0]
  const childReacted = applyCommand(deleted,'ops',{...react,messageId:child.id})
  const childRemoved = applyCommand(childReacted,'finance',{...remove,messageId:child.id})
  assert.deepEqual(thread(childRemoved).map(m => m.message),['Message deleted','Message deleted'])
  assert.deepEqual(thread(childRemoved)[1].reactions,{'👍':['ops']})
})

test('Relay reactions are participant-only toggles on each chat and reply, without new activity', () => {
  const sent = applyCommand(initial, 'ops', {type:'sendMessage', recipientId:'finance', message:'Ready?'})
  const [parent] = sent.notifications
  const post = {type:'toggleReaction', messageId:parent.id, emoji:'👍🏿'}
  const one = applyCommand(sent, 'ops', post)
  const two = applyCommand(one, 'finance', post)
  const more = applyCommand(two, 'finance', {...post, emoji:'👩‍💻'})
  assert.deepEqual(Object.keys(more.notifications[0].reactions), ['👍🏿','👩‍💻'])
  const joined = applyCommand(one, 'finance', {...post, emoji:'👩‍💻'})
  assert.deepEqual(Object.keys(applyCommand(joined, 'finance', post).notifications[0].reactions), ['👍🏿','👩‍💻'])
  const ranking = msg => rankedReactions(msg.notifications[0].reactions).map(([emoji]) => emoji)
  assert.deepEqual(ranking(joined), ['👍🏿','👩‍💻'])
  const first = applyCommand(joined,'ops',{...post,emoji:'👩‍💻'})
  assert.deepEqual(ranking(first), ['👩‍💻','👍🏿'])
  assert.deepEqual(ranking(applyCommand(first,'finance',post)), ['👍🏿','👩‍💻'])
  assert.equal(parent.reactions, undefined)
  assert.deepEqual(one.notifications[0].reactions, {'👍🏿':['ops']})
  assert.deepEqual(more.notifications, [{...parent, reactions:{'👍🏿':['ops','finance'], '👩‍💻':['finance']}}])
  const remove = applyCommand(more, 'ops', post)
  const last = applyCommand(remove, 'finance', post)
  assert.deepEqual(last.notifications[0].reactions, {'👩‍💻':['finance']})
  const reply = applyCommand(last, 'finance', {type:'sendMessage', recipientId:'ops', replyTo:parent.id, message:'Yes'})
  const reacted = applyCommand(reply, 'ops', {...post, messageId:reply.notifications[0].id})
  assert.equal(reacted.notifications[1], reply.notifications[1])
  assert.deepEqual(reacted.notifications[0].reactions, {'👍🏿':['ops']})
  for (const emoji of ['','hello','__proto__','😅😅','👍🏻👍🏽',null]) {
    assert.throws(() => applyCommand(sent, 'ops', {...post, emoji}), /single emoji/)
  }
  assert.throws(() => applyCommand(sent, 'admin', post), /unavailable/)
  assert.throws(() => applyCommand(sent, 'ops', {...post, messageId:'missing'}), /unavailable/)
  const removed = applyCommand(sent, 'admin', {type:'removeUser', userId:'finance'})
  assert.throws(() => applyCommand(removed, 'ops', post), /unavailable/)
  assert.throws(() => applyCommand(removed, 'finance', post), /workspace/)
  const skills = {...sent, notifications:[{...parent, kind:'skills'}]}
  assert.throws(() => applyCommand(skills, 'ops', post), /unavailable/)
})

test('Relay only accepts inline replies to a top-level chat between the same two members', () => {
  const state = applyCommand(initial, 'ops', {type:'sendMessage', recipientId:'admin', message:'Order ready?'})
  const replyTo = state.notifications[0].id
  const post = {type:'sendMessage', recipientId:'ops', replyTo, message:'Ready'}
  const sent = applyCommand(state, 'admin', post)
  assert.equal(sent.notifications[0].replyTo, replyTo)
  const own = applyCommand(state, 'ops', {...post, recipientId:'admin'})
  assert.equal(own.notifications[0].replyTo, replyTo)
  const other = applyCommand(sent, 'finance', {type:'sendMessage', recipientId:'admin', message:'Other'})
  other.notifications.push({kind:'skills', id:'review', userId:'ops', senderId:'admin'})
  for (const id of ['missing','review',sent.notifications[0].id,other.notifications[0].id]) {
    assert.throws(() => applyCommand(other,'admin',{...post,replyTo:id}), /this conversation/)
  }
  const fileId = '06f891cf-9a90-4eef-805c-c937da843dc5'
  assert.equal(applyCommand(state, 'admin', {...post, message:'', attachments:[fileId]}).notifications[0].message,'1 attachment')
  for (const attachments of [['invalid-id'], [fileId,fileId], [fileId, undefined]]) {
    assert.throws(() => applyCommand(state,'admin',{...post,attachments}), /Invalid file/)
  }
})

test('a group thread accepts sibling replies and rejects replies to replies from every member', () => {
  const recipientId = 'group:' + crypto.randomUUID()
  const group = applyCommand(initial,'ops',createGroup(recipientId))
  const send = {type:'sendMessage',recipientId,message:'Ready?'}
  const posted = applyCommand(group,'ops',send)
  const replyTo = posted.notifications[0].id
  const first = applyCommand(posted,'admin',{...send,replyTo,message:'Yes'})
  for (const actor of ['ops','admin','finance']) {
    assert.throws(() => applyCommand(first,actor,{...send,replyTo:first.notifications[0].id}), /this conversation/)
  }
  const second = applyCommand(first,'finance',{...send,replyTo,message:'Me too'})
  assert.deepEqual(second.notifications.slice(0,2).map(entry => entry.replyTo), [replyTo,replyTo])
})

test('Relay groups chats and skill notices without crossing profiles', () => {
  const received = [
    {id:'chat', kind:'chat', senderId:'admin', userId:'ops', read:false, message:'Check this', createdAt:'2026-01-02T00:00:00Z'},
    {id:'skill', kind:'skills', senderId:'admin', userId:'ops', read:true, message:'Check published', createdAt:'2026-01-01T00:00:00Z'},
  ]
  const sent = [{id:'sent', kind:'chat', senderId:'ops', userId:'admin', message:'Thanks', createdAt:'2026-01-03T00:00:00Z'}]
  const rows = conversations(initial, 'ops', received, sent)
  assert.equal(rows.size, 2)
  assert.deepEqual(rows.get('admin').messages.map(entry => entry.id), ['skill', 'chat', 'sent'])
  assert.deepEqual(rows.get('admin').unread, ['chat'])
  const other = conversations(initial, 'finance', received, sent)
  assert.equal(other.size, 2)
  assert.equal([...other.values()].flatMap(row => row.messages).length, 0)
})

test('saved roles, grants and delegations drop retired permissions', () => {
  const port = sharedStorage()
  const legacy = createSeed()
  legacy.grants.admin.push('retired')
  legacy.defaultRoles[0].permissions.push('retired')
  legacy.delegation = {id:'sample', userId:'ops', grantedBy:'admin', revision:1, startsAt:0, expiresAt:1, permissions:['admin','retired']}
  port.write(JSON.stringify(legacy))
  const restored = createRepository(port).getSnapshot()
  assert.deepEqual(restored.grants.admin, initial.grants.admin)
  assert.deepEqual(restored.defaultRoles, initial.defaultRoles)
  assert.deepEqual(restored.delegation.permissions, ['admin'])
})

test('only permanent admins can choose a validated workspace accent, including on older snapshots', async () => {
  const port = sharedStorage()
  const legacy = createSeed()
  delete legacy.accent
  port.write(JSON.stringify(legacy))
  const repo = createRepository(port)
  const other = createRepository(port)
  assert.equal(repo.getSnapshot().accent, 'Neutral')
  const change = {type: 'setWorkspaceAccent', accent: 'Teal'}
  await assert.rejects(repo.execute('ops', change), /Workspace admins/)
  await assert.rejects(repo.execute('admin', {...change, accent: 'unknown'}), /valid workspace accent/)
  await repo.execute('admin', {type: 'delegate', userId: 'ops', minutes: 10, permissions: ['admin']})
  await assert.rejects(repo.execute('ops', change), /Workspace admins/)
  await repo.execute('admin', change)
  port.flush()
  assert.equal(other.getSnapshot().accent, 'Teal')
  assert.equal(createRepository(port).getSnapshot().accent, 'Teal')
  assert.deepEqual(other.getSnapshot().orders, legacy.orders)
})

test('workspace hex colors are normalized, validated and restored', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const set = accent => repo.execute('admin', {type:'setWorkspaceAccent', accent})
  assert.equal(repo.getSnapshot().accent, 'Neutral')
  await set('Indigo')
  assert.equal(createRepository(port).getSnapshot().accent, 'Indigo')
  await set(' 09f ')
  assert.equal(repo.getSnapshot().accent, '#0099FF')
  await set('#Aa110f')
  await assert.rejects(repo.execute('ops', {type:'setWorkspaceAccent', accent:'#000'}), /Workspace admins/)
  for (const value of ['#abcd', '#ff000080', 'red', '#abcxyz', 'var(--danger)', '##fff', 42, null]) {
    await assert.rejects(set(value), /valid workspace accent/)
  }
  assert.equal(createRepository(port).getSnapshot().accent, '#AA110F')
})

function agentSeed() {
  const state = createSeed()
  state.workspaceModel = {...defaultModelSettings(), enabled:true}
  state.grants.ops.push('codenameModel')
  state.grants.finance.push('codenameModel')
  return state
}

function configuration(revision = 1, models = ['gpt-5.4']) {
  return {...defaultModelSettings(), enabled:true, revision, providers:{openai:{enabled:true, models, roles:{}}}}
}

test('attachment names preserve multilingual text and strip misleading filename controls', () => {
  assert.equal(attachmentName('工程表-اختبار.csv'), '工程表-اختبار.csv')
  assert.equal(attachmentName('plan\u202egnp.exe'), 'plan_gnp.exe')
  assert.equal(attachmentName('one/two\\three\u0000\u0085.csv'), 'one_two_three__.csv')
  for (const name of ['', '.', '..']) assert.equal(attachmentName(name), 'attachment')
})

test('hosted menus reject unrecognized models, invalid effort levels and duplicate entries', () => {
  const menu = {models:['gpt-5.4','claude-haiku-4-5'],effortLevels:['medium']}
  assert.deepEqual(readModelMenu(menu), menu)
  for (const bad of [null, {}, {...menu,models:['other']}, {...menu,models:['gpt-5.4','gpt-5.4']},
    {...menu,effortLevels:[]}, {...menu,effortLevels:['other']}, {models:[],effortLevels:[]}]) {
    assert.equal(readModelMenu(bad), null)
  }
})

test('hosted Agent access is actor-bound, validated and never serialized with demo grants', async () => {
  const menu = {models:['gpt-5.4'],effortLevels:['low']}
  const data = {userId:'ops',enabled:true,codenameModel:false,workspaceModel:true,...menu}
  const session = readModelSession(data,'ops')
  assert.deepEqual(session,{userId:'ops',codenameModel:false,workspaceModel:true,menu})
  for (const patch of [{enabled:false},{enabled:'yes'},{userId:'finance'},{workspaceModel:false},
    {models:['bad']},{effortLevels:[]},{codenameModel:null},{workspaceModel:undefined}]) {
    assert.equal(readModelSession({...data,...patch},'ops'),null)
  }
  const port = sharedStorage()
  port.write(JSON.stringify(agentSeed()))
  const repo = createRepository(port)
  repo.setModelSession(null)
  const save = {type:'saveSkill',name:'Check',instructions:'Check inventory'}
  await assert.rejects(repo.execute('ops',save),/Agent access/)
  repo.setModelSession(session)
  await repo.execute('ops',save)
  const state = repo.getSnapshot()
  assert.equal(canUseAgent(state,'admin'),false)
  assert.equal(can(state,'ops','workspaceModel'),true)
  assert.equal(can(state,'ops','codenameModel'),false)
  assert.equal(JSON.stringify(state).includes('gpt-5.4'),false)
  assert.equal(createRepository(port).getSnapshot()[modelSession],undefined)
  repo.setModelSession(null)
  await assert.rejects(repo.execute('ops',save),/Agent access/)
})

test('hosted settings validate seats, provider access, permissions and exact spend before rendering', () => {
  const seat = {id:'worker',role:'staff',title:'Staff',name:'Member',paused:false,allowanceMicroUsd:null,topUpMicroUsd:0}
  const row = {user:seat.id,model:'gpt-5.4',usedNanoUsd:123,reservedNanoUsd:456,tokens:4,requests:1}
  const config = configuration()
  delete config.overrides
  const data = {...config,canManage:true,canReadUsage:true,period:'2026-12',seats:[seat],usage:[row]}
  assert.deepEqual(readModelSettings(data), data)
  const openai = config.providers.openai
  for (const patch of [{revision:-1},{workspaceMicroUsd:0.25},{period:'2026-13'}, {canManage:'false'},
    {canReadUsage:false}, {usage:[{...row,usedNanoUsd:Number.MAX_SAFE_INTEGER+1}]}, {seats:[{...seat,paused:'false'}]},
    {providers:{openai:{...openai,key:'should-never-be-returned'}}}, {providers:{openai:{...openai,roles:{'gpt-5.4':null}}}},
    {providers:{anthropic:openai}}, {effortLevels:['medium','medium']}]) {
    assert.throws(() => readModelSettings({...data,...patch}), /Invalid workspace model response/)
  }
})

test('only permanent admins can change model settings and demo snapshots cannot retain secrets', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const other = createRepository(port)
  const save = (configuration, user = 'admin') => repo.execute(user, {type:'setWorkspaceModel', configuration})
  const config = configuration()
  assert.equal(repo.getSnapshot().workspaceModel, null)
  await assert.rejects(save(config,'ops'), /Workspace admins/)
  await repo.execute('admin', {type:'delegate', userId:'ops', permissions:['admin'], minutes:10})
  await assert.rejects(save(config,'ops'), /Workspace admins/)
  await save({...config, apiKey:'discard-me', providers:{openai:{...config.providers.openai,token:'discard-me'}}})
  port.flush()
  assert.deepEqual(other.getSnapshot().workspaceModel, config)
  assert.ok(!port.read().includes('discard-me'))
  await assert.rejects(save(config),/changed/)
  for (const invalid of [undefined,{}, {providers:{other:{}}}, ...[[''],['sk-example'],['gpt-5.4','gpt-5.4'],['claude-sonnet-4-6']].map(ids => configuration(2,ids))]) {
    await assert.rejects(save(invalid))
  }
  await assert.rejects(save(null,'ops'), /Workspace admins/)
  await save(null)
  assert.equal(createRepository(port).getSnapshot().workspaceModel, null)
  assert.deepEqual(repo.getSnapshot().grants,initial.grants)
})

test('only permanent admins start with Agent, independent of providers or spending limits', () => {
  const added = applyCommand(initial,'admin',{type:'addRole',name:'Builder',permissions:['workspaceModel','codenameModel']})
  const enabled = applyCommand(added,'admin',{type:'setWorkspaceModel',configuration:{...defaultModelSettings(),enabled:true,revision:1}})
  const configured = applyCommand(enabled,'admin',{type:'setWorkspaceModel',configuration:configuration(2)})
  for (const state of [added,enabled,configured]) {
    const on = state.workspaceModel?.enabled === true
    for (const user of state.users) assert.equal(canUseAgent(state,user.id),on && user.role === 'admin')
    for (const role of workspaceRoles(state)) {
      const permissions = initialUserGrants(role)
      const joined = applyCommand(state,'admin',{type:'addUser',name:'New User',role:role.id,email:'new@shop.example',permissions})
      const user = joined.users.at(-1)
      for (const item of ['workspaceModel','codenameModel','agent.modules.draft']) {
        assert.equal(permissions.includes(item),role.id === 'admin')
        assert.equal(can(joined,user.id,item),on && role.id === 'admin')
      }
      if (on) assert.equal(seatLimit(joined.workspaceModel,user.id,'2026-12').allowanceMicroUsd,null)
      assert.deepEqual(joined.workspaceModel,state.workspaceModel)
    }
  }
})

test('AI off blocks all Agent commands, including stale assignments, while preserving deliberate grants', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const other = createRepository(port)
  const power = (enabled, revision) => repo.execute('admin',{type:'setWorkspaceModel',configuration:{...configuration(revision),enabled}})
  const assign = {type:'permissions',userId:'ops',permissions:['workspaceModel','agent.modules.draft']}
  const delegate = {type:'delegate',userId:'finance',permissions:['admin','codenameModel'],minutes:1}
  const select = {type:'chooseAgentModel',provider:'openai',model:'gpt-5.4',effort:'high'}
  const save = {type:'saveSkill',name:'Check',instructions:'Review'}
  await assert.rejects(repo.execute('admin',delegate),/AI features/)
  await assert.rejects(repo.execute('admin',{type:'addUser',name:'Dana May',email:'dana@example.com',
    role:'finance',permissions:['codenameModel']}),/AI features/)
  await power(true,1)
  await repo.execute('admin',assign)
  await repo.execute('admin',delegate)
  await repo.execute('ops',select)
  await repo.execute('admin',select)
  port.flush()
  await power(false,2)
  const disabled = createRepository(port).getSnapshot()
  for (const {id} of disabled.users) {
    assert.equal(canUseAgent(disabled,id),false)
    for (const item of ['workspaceModel','codenameModel','agent.modules.draft']) assert.equal(can(disabled,id,item),false)
    for (const command of [save,{type:'chooseAgentModel',provider:'codename'},select]) {
      await assert.rejects(other.execute(id,command),/Agent access|permission/)
    }
  }
  await assert.rejects(other.execute('admin',{...save,type:'createWorkspaceSkill'}),/administrator/)
  await assert.rejects(other.execute('admin',{...assign,permissions:['codenameModel']}),/AI features/)
  assert.deepEqual(disabled.agentModelChoices,{})
  assert.deepEqual(disabled.agentEffortChoices,{})
  assert.equal(can(disabled,'finance','admin'),true)
  await repo.execute('admin',{...assign,permissions:['request','workspaceModel']})
  await power(true,3)
  const restored = createRepository(port).getSnapshot()
  assert.equal(can(restored,'ops','workspaceModel'),true)
  assert.equal(can(restored,'ops','agent.modules.draft'),false)
  assert.equal(permissionSource(restored,'finance','codenameModel'),'delegated')
  assert.equal(canUseAgent(restored,'finance',restored.delegation.expiresAt),false)
  await repo.execute('ops',select)
  await repo.execute('admin',{...assign,permissions:[]})
  assert.deepEqual(repo.getSnapshot().agentModelChoices,{})
  assert.deepEqual(repo.getSnapshot().agentEffortChoices,{})
  await power(false,4)
  await power(true,5)
  assert.equal(canUseAgent(createRepository(port).getSnapshot(),'ops'),false)
})

test('old defaults cannot become employee grants when the workspace enables AI', async () => {
  const legacy = agentSeed()
  delete legacy.explicitModelGrants
  legacy.workspaceModel = configuration()
  legacy.grants.finance.push('workspaceModel')
  const employee = {...legacy.users[0],id:crypto.randomUUID()}
  legacy.users.push(employee)
  legacy.grants[employee.id] = ['request','codenameModel','workspaceModel']
  legacy.agentModelChoices[employee.id] = 'gpt-5.4'
  legacy.grants.admin = ['admin']
  const port = sharedStorage()
  port.write(JSON.stringify(legacy))
  const repo = createRepository(port)
  const state = repo.getSnapshot()
  assert.deepEqual(state.grants[employee.id],['request'])
  assert.deepEqual(state.agentModelChoices,{})
  assert.equal(canUseAgent(state,'ops'),false)
  assert.equal(canUseAgent(state,'admin'),true)
  assert.equal(can(state,'finance','codenameModel'),false)
  assert.equal(can(state,'finance','workspaceModel'),true)
  await repo.execute('admin',{type:'permissions',userId:employee.id,permissions:['codenameModel']})
  assert.equal(canUseAgent(createRepository(port).getSnapshot(),employee.id),true)
})

test('allowances inherit dynamically and only supplemental credit expires in the next UTC month', () => {
  const settings = configuration()
  assert.equal(parseUSD('2.500001'),2500001)
  assert.equal(parseUSD('0.000001'),1)
  for (const bad of ['-1','0.0000001','1e2','','$10','1000000.01']) assert.throws(() => parseUSD(bad))
  settings.overrides.ops = {period:'2026-12',paused:true,allowanceMicroUsd:0,topUpMicroUsd:50}
  assert.equal(seatLimit(settings,'ops','2026-12').topUpMicroUsd,50)
  assert.deepEqual(seatLimit(settings,'ops','2027-01'),{paused:true,allowanceMicroUsd:0,topUpMicroUsd:0})
  assert.equal(seatLimit(settings,'new','2027-01').allowanceMicroUsd,null)
  assert.equal(availableModels(settings,initial.users[0]),null)
  settings.overrides.ops.paused = false
  settings.providers.openai.roles['gpt-5.4'] = ['admin']
  assert.equal(availableModels(settings,initial.users[0]),null)
  assert.deepEqual(availableModels(settings,initial.users[2]).models,['gpt-5.4'])
})

test('model permissions are independent, role bounded and expire with a delegation', () => {
  const start = Date.parse('2026-12-01T10:00:00Z')
  const run = (state, command) => applyCommand(state, 'admin', command, new Date(start).toISOString())
  const access = (state, userId, now = start) =>
    ['codenameModel', 'workspaceModel'].map(item => permissionSource(state, userId, item, now))
  const enabled = run(initial,{type:'setWorkspaceModel',configuration:configuration()})
  assert.deepEqual(access(enabled, 'admin'), ['saved', 'saved'])
  assert.deepEqual(access(enabled, 'ops'), [undefined, undefined])
  const added = run(enabled, {type:'addRole', name:'Builder', permissions:['workspaceModel']})
  const role = added.customRoles[0].id
  const user = {type:'addUser', name:'Dana May', email:'dana@example.com', role, permissions:['workspaceModel']}
  assert.throws(() => run(added, {...user, permissions:['codenameModel']}), /available/)
  const joined = run(added, user)
  const id = joined.users.at(-1).id
  assert.deepEqual(access(joined, id), [undefined, 'saved'])
  assert.equal(can(joined, id, 'admin'), false)
  const delegated = run(joined, {type:'delegate', userId:id, permissions:['codenameModel'], minutes:1})
  assert.deepEqual(access(delegated, id), ['delegated', 'saved'])
  assert.equal(can(delegated, id, 'finance', start), false)
  assert.deepEqual(access(delegated, id, start + 60000), [undefined, 'saved'])
  const revoked = run(joined, {type:'editRole', roleId:role, name:'Reader', permissions:['codenameModel']})
  assert.deepEqual(access(revoked, id), [undefined, undefined])
  const reader = run(revoked, {type:'permissions', userId:id, permissions:['codenameModel']})
  assert.deepEqual(access(reader, id), ['saved', undefined])
})

test('drafting is independent of model choice and never confers data or administrator access', () => {
  const draft = 'agent.modules.draft'
  const now = Date.parse('2026-12-01T10:00:00Z')
  const run = (state, command) => applyCommand(state, 'admin', command, new Date(now).toISOString())
  const enabled = run(initial,{type:'setWorkspaceModel',configuration:configuration()})
  const assign = permissions => run(enabled, {type:'permissions', userId:'ops', permissions})
  assert.equal(can(enabled,'admin',draft),true)
  for (const actor of ['ops','finance']) assert.equal(can(enabled,actor,draft),false)
  for (const model of ['workspaceModel','codenameModel']) {
    const viewer = assign([model])
    assert.equal(canUseAgent(viewer,'ops'),true)
    assert.equal(can(viewer,'ops',draft),false)
    const builder = assign([model,draft])
    assert.equal(can(builder,'ops',draft),true)
    assert.equal(canUseAgent(builder,'ops'),true)
    for (const unrelated of ['finance','review','admin','request','fulfill']) {
      assert.equal(can(builder,'ops',unrelated),false)
    }
    const revoked = run(builder,{type:'editRole',roleId:'operations',name:'Operations',permissions:[model]})
    assert.equal(can(revoked,'ops',draft),false)
    assert.equal(can(revoked,'ops',model),true)
    assert.throws(() => run(revoked,{type:'permissions',userId:'ops',permissions:[draft]}),/available/)
  }
  assert.equal(canUseAgent(assign([draft]),'ops'),false)
  const delegated = run(enabled,{type:'delegate',userId:'finance',permissions:['admin',draft],minutes:1})
  assert.equal(permissionSource(delegated,'finance',draft,now),'delegated')
  assert.equal(can(delegated,'finance',draft,now+60000),false)
  assert.equal(can(delegated,'finance','workspaceModel',now),false)
  const manager = run(enabled,{type:'delegate',userId:'finance',permissions:['admin'],minutes:1})
  assert.equal(canUseAgent(manager,'finance',now),false)
  assert.equal(can(manager,'finance',draft,now),false)
})

test('restoring a workspace adds drafting only to permanent admins and preserves custom role restrictions', () => {
  const port = sharedStorage()
  const legacy = createSeed()
  const draft = 'agent.modules.draft'
  legacy.grants.admin = legacy.grants.admin.filter(item => item !== draft)
  legacy.workspaceModel = configuration()
  legacy.grants.finance.push('workspaceModel')
  for (const role of legacy.defaultRoles) role.permissions = role.permissions.filter(item => item !== draft)
  port.write(JSON.stringify(legacy))
  const state = createRepository(port).getSnapshot()
  assert.deepEqual(state.defaultRoles,legacy.defaultRoles)
  assert.equal(can(state,'finance','workspaceModel'),true)
  assert.equal(can(state,'finance',draft),false)
  assert.equal(can(state,'admin',draft),true)
})

test('older provider selections need a key and only known sample-key metadata migrates', () => {
  const port = sharedStorage()
  const workspaceModel = {provider:'openai', models:['gpt-5.4'], token:'discard-me'}
  port.write(JSON.stringify({...createSeed(), workspaceModel}))
  assert.equal(createRepository(port).getSnapshot().workspaceModel,null)
  port.write(JSON.stringify({...createSeed(),workspaceModel:{...workspaceModel,method:'demo-api-key'}}))
  const restored = createRepository(port).getSnapshot()
  assert.deepEqual(restored.workspaceModel,{...configuration(0),enabled:false})
  assert.equal(canUseAgent(restored,'admin'),false)
})

test('model choices are personal, limited to enabled IDs and reset when those IDs disappear', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const set = models => repo.execute('admin', {type:'setWorkspaceModel', configuration:models
    ? configuration((repo.getSnapshot().workspaceModel?.revision ?? 0)+1,models) : null})
  const choose = (user, model, provider = 'openai') => repo.execute(user, {type:'chooseAgentModel', provider, model})
  const models = ['gpt-5.4', 'gpt-5.4-mini']
  await assert.rejects(choose('admin', models[0]), /permission/)
  await set(models)
  await assert.rejects(choose('ops', models[0]), /permission/)
  await assert.rejects(choose('admin', models[0], 'anthropic'), /enabled/)
  await assert.rejects(choose('admin', 'gpt-5.4-nano'), /enabled/)
  await repo.execute('admin', {type:'permissions', userId:'ops', permissions:['workspaceModel']})
  await choose('admin', models[0])
  await choose('ops', models[1])
  assert.deepEqual(createRepository(port).getSnapshot().agentModelChoices, {admin:models[0], ops:models[1]})
  await set([models[0]])
  assert.deepEqual(repo.getSnapshot().agentModelChoices, {admin:models[0]})
  await assert.rejects(choose('ops', models[1]), /enabled/)
  await set(null)
  assert.deepEqual(repo.getSnapshot().agentModelChoices, {})
})

test('effort choices are personal, validated against current workspace levels and cleared when unavailable', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const model = 'gpt-5.4'
  const provider = 'openai'
  const set = effortLevels => repo.execute('admin', {type:'setWorkspaceModel', configuration:{
    ...configuration((repo.getSnapshot().workspaceModel?.revision ?? 0)+1), effortLevels,
  }})
  const choose = (user, effort) => repo.execute(user, {type:'chooseAgentModel', provider, model, effort})
  for (const invalid of [[], 'high', ['fast'], ['medium','medium']]) {
    await assert.rejects(set(invalid), /effort levels/)
  }
  await set(['high','low'])
  assert.deepEqual(repo.getSnapshot().workspaceModel.effortLevels, ['low','high'])
  await assert.rejects(choose('ops','low'), /permission/)
  await assert.rejects(choose('admin','medium'), /effort level/)
  await repo.execute('admin', {type:'permissions', userId:'ops', permissions:['workspaceModel']})
  await choose('ops','low')
  await choose('admin','high')
  assert.deepEqual(createRepository(port).getSnapshot().agentEffortChoices, {ops:'low',admin:'high'})
  await set(['low'])
  assert.deepEqual(repo.getSnapshot().agentEffortChoices, {ops:'low'})
  await assert.rejects(choose('admin','high'), /effort level/)
  await repo.execute('admin', {type:'setWorkspaceModel', configuration:null})
  assert.deepEqual(repo.getSnapshot().agentEffortChoices, {})
})

test('codename is a personal selection and both kinds of model require live grants', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const codename = {type:'chooseAgentModel', provider:'codename'}
  const workspace = {type:'chooseAgentModel', provider:'openai', model:'gpt-5.4'}
  await repo.execute('admin', {type:'setWorkspaceModel', configuration:configuration()})
  await repo.execute('admin', workspace)
  await repo.execute('admin', codename)
  assert.equal(createRepository(port).getSnapshot().agentModelChoices.admin, undefined)
  await assert.rejects(repo.execute('ops', workspace), /permission/)
  await repo.execute('admin', {type:'permissions', userId:'ops', permissions:['workspaceModel']})
  await repo.execute('ops', workspace)
  await assert.rejects(repo.execute('ops', codename), /permission/)
  assert.equal(repo.getSnapshot().agentModelChoices.ops, workspace.model)
  const legacy = {...repo.getSnapshot(), workspaceModel:{provider:'openai', models:[workspace.model]}}
  assert.throws(() => applyCommand(legacy, 'admin', workspace), /permission/)
})

test('slash search combines default and shared skills with only the current user’s personal skills', () => {
  const personal = [
    {userId:'ops', id:'a', name:'Purchase orders'},
    {userId:'ops', id:'b', name:'Open purchase orders'},
    {userId:'ops', id:'c', name:'Résumé'},
    {userId:'finance', id:'d', name:'Payroll'},
  ]
  const workspace = [{id:'team', name:'Shift handoff', description:'Prepare a shift handoff.'}]
  const state = {...agentSeed(), skills:personal, workspaceSkills:workspace}
  const skills = availableSkills(state, 'ops')
  const ids = (query, recent) => searchSkills(skills, query, recent).map(item => item.id)
  const feedback = feedbackSkill
  assert.equal(feedback.description, 'Share feedback with the codename team.')
  assert.deepEqual(availableSkills(agentSeed(), 'admin'), [feedback])
  assert.deepEqual(availableSkills({...agentSeed(), workspaceSkills:[{id:'feedback', name:'Override', description:'Replace'}]}, 'ops'), [feedback])
  assert.deepEqual(availableSkills({...agentSeed(), skills:personal}, 'finance').map(item => item.id), ['d', feedback.id])
  assert.deepEqual(ids('').slice(-2), [feedback.id, 'team'])
  assert.deepEqual(ids('handoff'), ['team'])
  assert.equal(skills.at(-1).description, workspace[0].description)
  assert.deepEqual(ids('payroll'), [])
  assert.deepEqual(ids('PO', ['b']), ['a','b'])
  assert.deepEqual(ids('purch', ['b']), ['a','b'])
  assert.deepEqual(ids('pord'), ['a','b'])
  assert.deepEqual(ids('RESUME'), ['c'])
  for (const query of ['feedback','fdbk','feadback','feedbcak']) assert.deepEqual(ids(query), [feedback.id])
  assert.deepEqual(ids('zzz'), [])
  assert.equal(matchesSkillStart(skills, 'P'), false)
  assert.equal(matchesSkillStart(skills, 'PO'), false)
  assert.equal(matchesSkillStart(skills, 'PU'), true)
  assert.equal(matchesSkillStart(skills, 'purch'), true)
  assert.equal(matchesSkillStart(skills, 're'), true)
  assert.equal(matchesSkillStart(skills, 'pa'), false)
  assert.equal(ids('', ['b'])[0], 'b')
})

test('Feedback and other workspace skills stay read-only even for admins', () => {
  const state = agentSeed()
  state.workspaceSkills = [{id:'shift', name:'Shift status', description:'Summarize this shift.'}]
  for (const actor of ['ops', 'finance', 'admin']) {
    for (const id of [feedbackSkill.id, 'shift', 'workspace:shift']) {
      assert.throws(() => applyCommand(state, actor, {type:'saveSkill', id, name:'Rewrite', instructions:'Change'}), /no longer available/)
      assert.throws(() => applyCommand(state, actor, {type:'deleteSkill', id}), /no longer available/)
    }
  }
  const personal = [{userId:'admin', id:'mine', name:'Feedback', instructions:'Private'}]
  const choices = availableSkills({...state, skills:personal}, 'admin')
  assert.deepEqual(searchSkills(choices, 'feedback', ['mine']).map(item => item.id), [feedbackSkill.id, 'mine'])
})

test('skills belong to one profile, require current Agent access and survive a reload', async () => {
  const port = sharedStorage()
  const legacy = agentSeed()
  delete legacy.skills
  port.write(JSON.stringify(legacy))
  const repo = createRepository(port)
  const create = {type:'saveSkill', name:' Check delays ', instructions:' Check late orders. ', userId:'admin'}
  assert.deepEqual(repo.getSnapshot().skills, [])
  await repo.execute('ops', create)
  const [skill] = createRepository(port).getSnapshot().skills
  assert.ok(Number.isFinite(Date.parse(skill.createdAt)))
  assert.deepEqual(skill, {id:skill.id, createdAt:skill.createdAt, name:'Check delays', instructions:'Check late orders.', userId:'ops'})
  await assert.rejects(repo.execute('ops', {...create, name:'check delays'}), /already/)
  await assert.rejects(repo.execute('ops', {...create, instructions:' '}), /instructions/)
  await assert.rejects(repo.execute('ops', {...create, name:'a'.repeat(81)}), /Shorten/)
  await repo.execute('finance', create)
  const update = {...create, id:skill.id, name:'Summarize delays'}
  const remove = {type:'deleteSkill', id:skill.id}
  await assert.rejects(repo.execute('admin', update), /available/)
  await assert.rejects(repo.execute('finance', remove), /available/)
  await repo.execute('ops', update)
  assert.equal(repo.getSnapshot().skills[0].name, update.name)
  assert.equal(repo.getSnapshot().skills[0].createdAt, skill.createdAt)
  await repo.execute('admin', {type:'permissions', userId:'ops', permissions:[]})
  for (const command of [create, update, remove]) await assert.rejects(repo.execute('ops', command), /Agent access/)
  await repo.execute('admin', {type:'delegate', userId:'ops', permissions:['workspaceModel'], minutes:1})
  const state = repo.getSnapshot()
  assert.throws(() => applyCommand(state, 'ops', remove, new Date(state.delegation.expiresAt).toISOString()), /Agent access/)
  await repo.execute('ops', remove)
  await assert.rejects(repo.execute('ops', update), /available/)
  assert.deepEqual(repo.getSnapshot().skills.map(item => item.userId), ['finance'])
  await repo.execute('admin', {type:'removeUser', userId:'finance'})
  assert.deepEqual(repo.getSnapshot().skills, [])
})

test('skill names are unique per owner and per workspace, even across tabs', async () => {
  const port = sharedStorage()
  port.write(JSON.stringify(agentSeed()))
  const first = createRepository(port), second = createRepository(port)
  const create = {type:'saveSkill',name:'Café check',instructions:'Check the stock'}
  const equivalent = {...create,name:'  ＣＡＦＥ\u0301   CHECK '}
  const saves = await Promise.allSettled([first.execute('ops',create),second.execute('ops',equivalent)])
  assert.equal(saves[0].status,'fulfilled')
  assert.match(saves[1].reason.message,/already/)
  await second.execute('finance',equivalent)
  await first.execute('ops',{...create,name:'Other'})
  const [ops,finance,other] = first.getSnapshot().skills
  assert.notEqual(ops.id,finance.id)
  await assert.rejects(second.execute('ops',{...equivalent,id:other.id}),/already/)
  await first.execute('admin',{...create,type:'createWorkspaceSkill'})
  await assert.rejects(second.execute('admin',{...equivalent,type:'createWorkspaceSkill'}),/already/)
  await first.execute('ops',{type:'suggestSkill',id:ops.id})
  const [copy] = first.getSnapshot().skillCandidates
  const review = {...equivalent,type:'reviewSkill',id:copy.id,revision:0,publish:true,enabled:false}
  await assert.rejects(second.execute('admin',review),/already/)
  await second.execute('admin',{...review,name:'Shared check'})
  const state = second.getSnapshot()
  const [original,promoted] = state.workspaceSkills
  assert.equal(promoted.id,copy.id)
  assert.notEqual(promoted.id,ops.id)
  await assert.rejects(first.execute('admin',{...equivalent,type:'editWorkspaceSkill',id:promoted.id,revision:1}),/already/)
  const choices = availableSkills(state,'ops').map(skill => skill.id)
  assert.ok(choices.includes(ops.id) && choices.includes(original.id) && choices.includes(promoted.id))
  assert.ok(!choices.includes(finance.id))
  assert.ok(!availableSkills(state,'admin').some(item => 'userId' in item))
  assert.deepEqual(availableSkills({...state,workspaceModel:null},'ops'),[])
  assert.deepEqual(availableSkills({...state,grants:{...state.grants,ops:[]}},'ops'),[])
})

test('identical instructions are stored once and snapshots separate on the first edit or deletion', async () => {
  const port = sharedStorage()
  port.write(JSON.stringify(agentSeed()))
  const repo = createRepository(port)
  const instructions = 'Original instructions '.repeat(400).trim()
  const create = {type:'saveSkill', name:'Daily stock', instructions}
  await repo.execute('ops',create)
  const [personal] = repo.getSnapshot().skills
  const suggest = {type:'suggestSkill',id:personal.id}
  await repo.execute('ops',suggest)
  const [first] = repo.getSnapshot().skillCandidates
  assert.notEqual(first.id,personal.id)
  assert.equal(port.read().split(instructions).length,2)
  const other = createRepository(port)
  await other.execute('ops',{...create,id:personal.id,instructions:'Never shared'})
  await repo.execute('admin',{...create,type:'reviewSkill',id:first.id,revision:0,enabled:false,publish:true})
  const after = createRepository(port).getSnapshot()
  assert.equal(after.skillSubmissions[0].id,first.id)
  assert.equal(after.workspaceSkills[0].id,first.id)
  assert.equal(after.skillSubmissions[0].description,instructions)
  assert.equal(after.workspaceSkills[0].description,instructions)
  assert.equal(after.skills[0].instructions,'Never shared')
  assert.equal(port.read().split(instructions).length,2)
  await other.execute('ops',{type:'deleteSkill',id:personal.id})
  await repo.execute('admin',{...create,type:'editWorkspaceSkill',id:first.id,revision:1,instructions:'Reviewed'})
  const saved = createRepository(port).getSnapshot()
  assert.equal(saved.workspaceSkills[0].description,'Reviewed')
  assert.equal(saved.skillSubmissions[0].description,instructions)
  assert.ok(!port.read().includes('Never shared'))
  assert.ok(!Object.hasOwn(JSON.parse(port.read()),'skillTexts'))
})

test('legacy skill IDs stay opaque and a collision is repaired once along with its links', async () => {
  const port = sharedStorage()
  const id = '90071992547409931234'
  const sourceId = 'workspace:ops / "原"'
  const state = {...agentSeed(),version:3}
  state.skills = [{id,userId:'admin',name:'Mine',instructions:'Notes'},
    {id:sourceId,userId:'ops',name:'Count',instructions:'Private'}]
  state.workspaceSkills = [{id,sourceId,submittedBy:'ops',name:'Count',description:'Shared'}]
  const common = {kind:'skills',message:'Count',createdAt:'2026-10-02T00:00:00Z',read:true}
  state.notifications = [
    {...common,id:'z',senderId:'ops',userId:'admin',skill:{action:'suggest',candidateId:id,sourceId,name:'Count'}},
    {...common,id:'a',senderId:'admin',userId:'ops',skill:{action:'promote',workspaceId:id,sourceId,name:'Count',workspaceName:'Count'}},
  ]
  port.write(JSON.stringify(state))
  const saved = createRepository(port).getSnapshot()
  await port.exclusive(() => {})
  const loaded = createRepository(port).getSnapshot()
  const [request,decision] = loaded.notifications
  const [published] = loaded.workspaceSkills
  assert.notEqual(published.id,id)
  assert.equal(published.id,saved.workspaceSkills[0].id)
  assert.equal(loaded.skills[0].id,id)
  assert.equal(loaded.skills[1].id,sourceId)
  assert.equal(noticeSkill(loaded,'ops',request),loaded.skills[1])
  assert.equal(noticeSkill(loaded,'admin',request),published)
  assert.equal(noticeSkill(loaded,'ops',decision),published)
  assert.equal(availableSkills(loaded,'admin').at(-1).id,published.id)
})

test('upgrading names separates only conflicts within the same scope without losing instructions', async () => {
  const port = sharedStorage()
  const skills = ['Stock count','Ｓtock  Count','Stock count'].map((name, i) =>
    ({id:'s'+i, name, userId:i === 2 ? 'finance' : 'ops',instructions:'Instructions '+i}))
  const workspaceSkills = ['Stock count','Stock  count','Ｆeedback'].map((name, i) =>
    ({id:'w'+i, name, description:'Notes '+i}))
  port.write(JSON.stringify({...agentSeed(),version:2,skills,workspaceSkills}))
  const state = createRepository(port).getSnapshot()
  assert.deepEqual(state.skills.map(s => s.name),['Stock count','Ｓtock  Count (2)','Stock count'])
  assert.deepEqual(state.workspaceSkills.map(s => s.name),['Stock count','Stock  count (2)','Ｆeedback (2)'])
  assert.equal(state.skills[1].instructions,skills[1].instructions)
  assert.equal(state.workspaceSkills[1].id,workspaceSkills[1].id)
  await port.exclusive(() => {})
  assert.deepEqual(createRepository(port).getSnapshot(),state)
})

test('Relay list times switch at local day and week boundaries across a year change', () => {
  const format = relayListClock(new Date(2026,0,1,9,30).getTime())
  const midnight = new Date(2026,0,1)
  assert.equal(format(midnight).compact,midnight.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}))
  for (const day of [new Date(2025,11,31,23,59),new Date(2025,11,28)]) {
    assert.equal(format(day).compact,day.toLocaleDateString(undefined,{weekday:'short'}))
  }
  assert.equal(format(new Date(2025,11,27,23,59)).compact,'12/27/25')
  assert.equal(format(new Date(2025,0,2)).compact,'1/2/25')
})

test('Relay sidebar labels and full timestamps use local midnight, including Sundays and year changes', () => {
  const time = sent => sent.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})
  const check = (now,sent,prefix,day,hover) => {
    const clock = time(sent)
    const detail = prefix + ' ' + clock
    const list = relayListClock(now.getTime())(sent)
    assert.equal(list.hover,hover ?? clock)
    assert.equal(list.detail,detail)
    assert.deepEqual(relayClock(now.getTime())(sent.toISOString()),{prefix,day,time:clock,detail})
  }
  const now = new Date(2026,0,4,12)
  check(now,new Date(2026,0,4,0,0),'Today at','Today')
  check(now,new Date(2026,0,3,23,59),'Yesterday at','Yesterday','Yesterday')
  const older = new Date(2026,0,2,9)
  check(now,older,'01/02/26,',older.toLocaleDateString(undefined,{month:'short',day:'numeric'}),'01/02/26')
  const previous = new Date(2025,11,31,23,58)
  check(now,previous,'12/31/25,',previous.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}),'12/31/25')
  check(new Date(2026,0,1,0,3),previous,'Yesterday at','Yesterday','Yesterday')
  assert.deepEqual(relayClock(now.getTime())('invalid'),{time:'',day:'',prefix:'',detail:''})
  assert.deepEqual(relayListClock(now.getTime())(new Date(NaN)),{compact:'',hover:'',detail:''})
})

test('full skill ages switch to days before weeks and completed calendar months', () => {
  const start = Date.parse('2024-01-31T14:00:00Z')
  const after = hours => elapsed(start, start + hours * 3600000, true)
  assert.deepEqual([23,24,25,48,141,167,168,336].map(after),[
    '23 hours ago','1 day ago','1 day ago','2 days ago','5 days ago','6 days ago','1 week ago','2 weeks ago',
  ])
  assert.equal(elapsed(start,Date.parse('2024-02-29T13:59:59Z'),true),'4 weeks ago')
  assert.equal(elapsed(start,Date.parse('2024-02-29T14:00:00Z'),true),'1 month ago')
  assert.equal(elapsed(start,Date.parse('2024-03-31T14:00:00Z'),true),'2 months ago')
})

test('compact chat ages keep hours through the first week and count complete calendar months and years', () => {
  const start = Date.parse('2024-01-31T14:00:00Z')
  const after = minutes => elapsed(start, start + minutes * 60000)
  assert.deepEqual([0,1,59,60,1440,10079,10080,40320].map(after), ['Now','1min','59min','1h','24h','167h','1w','4w'])
  assert.equal(elapsed(start, Date.parse('2024-02-29T14:00:00Z')), '1mo')
  assert.equal(elapsed(start, Date.parse('2025-01-31T13:59:59Z')), '11mo')
  assert.equal(elapsed(start, Date.parse('2025-01-31T14:00:00Z')), '1y')
  assert.equal(elapsed(start, Date.parse('2026-06-30T14:00:00Z'), true), '2 years ago')
  assert.equal(elapsed(start, start + 3600000, true), '1 hour ago')
})

test('a promotion is a private copy until an admin enables it for review or publishes it', async () => {
  const port = sharedStorage()
  port.write(JSON.stringify(agentSeed()))
  const repo = createRepository(port)
  const create = {type:'saveSkill', name:'Hello', instructions:'Original'}
  await repo.execute('ops', create)
  const original = repo.getSnapshot().skills[0]
  const suggest = {type:'suggestSkill', id:original.id}
  await assert.rejects(repo.execute('finance', suggest), /no longer available/)
  await repo.execute('ops', suggest)
  await assert.rejects(repo.execute('ops', suggest), /already/)
  const pending = createRepository(port).getSnapshot()
  const [candidate] = pending.skillCandidates
  assert.notEqual(candidate.id, original.id)
  assert.deepEqual(candidate.enabledFor, [])
  assert.deepEqual(pending.notifications.map(n => [n.userId,n.kind]), [['admin','skills']])
  const [proposal] = pending.notifications
  assert.deepEqual(proposal.skill, {action:'suggest',candidateId:candidate.id,sourceId:original.id,name:original.name})
  assert.equal(noticeSkill(pending,'admin',proposal),candidate)
  assert.equal(noticeSkill(pending,'ops',proposal),pending.skills[0])
  assert.equal(noticeSkill(pending,'finance',proposal),undefined)
  const legacy = {...proposal,skill:undefined,message:'Suggested “Hello” for the workspace.'}
  assert.equal(noticeSkill(pending,'admin',legacy),undefined)
  assert.equal(noticeSkill(pending,'ops',legacy),undefined)
  const history = user => conversations(pending,user,pending.notifications,pending.notifications)
  assert.deepEqual(history('ops').get('admin').messages.map(messageText),['You suggested Hello for the workspace.'])
  assert.deepEqual(history('admin').get('ops').messages.map(messageText),['Alex Morgan suggested Hello for the workspace.'])
  assert.deepEqual(history('ops').get('admin').unread,[])
  assert.deepEqual(history('admin').get('ops').unread,[proposal.id])
  assert.deepEqual([...history('finance').values()].flatMap(row => row.messages),[])
  await repo.execute('ops', {...create, id:original.id, instructions:'New private copy'})
  await repo.execute('admin', {type:'delegate', userId:'finance', minutes:10, permissions:['admin']})
  const review = {type:'reviewSkill', id:candidate.id, revision:0, name:'Receiving checklist',
    instructions:'Review the delivery notes.', enabled:true, publish:false}
  const decline = {type:'declineSkill', id:candidate.id, revision:0}
  await assert.rejects(repo.execute('finance', review), /administrator/)
  await assert.rejects(repo.execute('finance', decline), /administrator/)
  assert.equal(repo.getSnapshot().skillCandidates[0].instructions, 'Original')
  function availableTo(userId) {
    return availableSkills(repo.getSnapshot(), userId).some(skill => skill.name === review.name)
  }
  assert.equal(availableTo('admin'), false)
  await repo.execute('admin', {...review, enabled:false})
  assert.equal(availableTo('admin'), false)
  await assert.rejects(repo.execute('admin', review), /changed/)
  await repo.execute('admin', {...review, revision:1})
  assert.equal(availableTo('admin'), true)
  assert.equal(availableTo('finance'), false)
  await assert.rejects(repo.execute('admin', {...review, revision:2, publish:true, name:'Feedback'}), /already/)
  await assert.rejects(repo.execute('admin', decline), /changed/)
  assert.equal(repo.getSnapshot().notifications.filter(n => n.userId === 'ops' && n.kind === 'skills').length, 0)
  await repo.execute('admin', {...review, revision:2, publish:true})
  const published = createRepository(port).getSnapshot()
  const decisions = published.notifications.filter(n => n.userId === 'ops' && n.kind === 'skills')
  assert.equal(decisions.length, 1)
  assert.equal(decisions[0].read, false)
  assert.equal(decisions[0].senderId, 'admin')
  assert.equal(decisions[0].message,'Hello was promoted to the workspace as Receiving checklist.')
  await assert.rejects(repo.execute('admin', {...decline, revision:2}), /changed/)
  assert.equal(published.skills[0].instructions, 'New private copy')
  assert.equal(published.skillCandidates.length, 0)
  assert.equal(published.workspaceSkills[0].name, review.name)
  assert.equal(noticeSkill(published,'admin',proposal),published.workspaceSkills[0])
  assert.deepEqual(decisions[0].skill, {action:'promote',sourceId:original.id,name:original.name,
    workspaceId:candidate.id,workspaceName:review.name})
  assert.equal(noticeSkill(published,'ops',proposal),published.skills[0])
  assert.equal(noticeSkill(published,'ops',decisions[0]),published.workspaceSkills[0])
  assert.equal(noticeSkill(published,'finance',decisions[0]),undefined)
  const oldDecision = {...decisions[0],skill:undefined,message:'Promoted “Hello” to the workspace as “Receiving checklist”.'}
  assert.equal(noticeSkill(published,'ops',oldDecision),undefined)
  assert.equal(noticeSkill(published,'admin',decisions[0]),published.workspaceSkills[0])
  const conversation = (viewer,peer) => conversations(published,viewer,published.notifications,published.notifications).get(peer)
  const reviewer = conversation('admin','ops')
  const submitter = conversation('ops','admin')
  for (const row of [reviewer,submitter]) {
    assert.deepEqual(row.messages.map(item => item.id),[proposal.id,decisions[0].id])
    assert.equal(messageText(row.messages[1]),decisions[0].message)
  }
  assert.deepEqual(reviewer.unread,[proposal.id])
  assert.deepEqual(submitter.unread,[decisions[0].id])
  assert.deepEqual(conversation('finance','admin').messages,[])
  assert.equal(noticeSkill(published,'admin',{...decisions[0],userId:'finance'}),undefined)
  assert.equal(noticeSkill(published,'admin',{...decisions[0],senderId:'finance'}),undefined)
  assert.deepEqual(skillSubmissions(published,'finance'),[]) // Delegated administration is insufficient.
  assert.equal(availableTo('finance'), true)
  await assert.rejects(repo.execute('ops', suggest), /already/)
  await repo.execute('ops', {type:'deleteSkill', id:original.id})
  assert.equal(repo.getSnapshot().workspaceSkills.length, 1)
  await repo.execute('ops', create)
  assert.equal(noticeSkill(repo.getSnapshot(),'ops',decisions[0]),repo.getSnapshot().workspaceSkills[0])
  assert.equal(noticeSkill(repo.getSnapshot(),'ops',proposal),undefined)
})

test('a promotion without a rename links to the workspace while the suggestion stays personal', () => {
  const skill = {name:'Check',instructions:'Review'}
  const saved = applyCommand(agentSeed(),'ops',{type:'saveSkill',...skill})
  const pending = applyCommand(saved,'ops',{type:'suggestSkill',id:saved.skills[0].id})
  const result = applyCommand(pending,'admin',{type:'reviewSkill',id:pending.skillCandidates[0].id,
    revision:0,publish:true,enabled:false,...skill})
  const row = conversations(result,'ops',result.notifications,result.notifications).get('admin')
  assert.equal(row.messages[1].message,'Check was promoted to the workspace.')
  assert.equal(messageText(row.messages[1]),row.messages[1].message)
  assert.deepEqual(row.messages[1].parts.filter(part => part.pill),[{text:'Check',pill:true}])
  assert.equal(noticeSkill(result,'ops',row.messages[0]),result.skills[0])
  assert.equal(noticeSkill(result,'ops',row.messages[1]),result.workspaceSkills[0])
  const replacement = {...result.workspaceSkills[0],id:'different'}
  const removed = {...result,workspaceSkills:[replacement]}
  assert.equal(noticeSkill(removed,'ops',row.messages[1]),result.skillSubmissions[0])
  assert.equal(noticeSkill(removed,'admin',row.messages[1]),result.skillSubmissions[0])
  assert.equal(noticeSkill(removed,'finance',row.messages[1]),undefined)
})

test('declining a candidate notifies the requester, keeps the original and makes the decision final', () => {
  let state = applyCommand(agentSeed(), 'ops', {type:'saveSkill', name:'Check', instructions:'Review'})
  const suggest = {type:'suggestSkill', id:state.skills[0].id}
  const denied = structuredClone(state)
  denied.grants.ops = []
  assert.throws(() => applyCommand(denied, 'ops', suggest), /Agent access/)
  state = applyCommand(state, 'ops', suggest)
  const candidate = state.skillCandidates[0]
  const result = applyCommand(state, 'admin', {type:'declineSkill', id:candidate.id, revision:0})
  assert.equal(result.notifications.length, state.notifications.length + 1)
  const [decision] = result.notifications
  assert.deepEqual([decision.userId, decision.kind, decision.read], ['ops', 'skills', false])
  assert.equal(decision.message,'Check was declined for the workspace.')
  assert.equal(noticeSkill(result,'ops',decision),result.skills[0])
  assert.equal(noticeSkill({...result,grants:denied.grants},'ops',decision),undefined)
  const [archived] = result.skillSubmissions
  assert.equal(archived.id,candidate.id)
  assert.equal(archived.description,candidate.instructions)
  assert.equal(archived.decision,'declined')
  assert.equal(archived.decidedAt,decision.createdAt)
  assert.equal(noticeSkill(result,'admin',state.notifications[0]),archived)
  assert.equal(noticeSkill(result,'ops',state.notifications[0]),result.skills[0])
  assert.equal(noticeSkill(result,'finance',state.notifications[0]),undefined)
  assert.deepEqual(result.skills, state.skills)
  assert.deepEqual(result.skillCandidates, [])
  assert.deepEqual(skillSubmissions(result,'ops'),[archived])
  assert.deepEqual(skillSubmissions(result,'admin'),[archived])
  assert.deepEqual(skillSubmissions(result,'finance'),[])
  assert.deepEqual(skillSubmissions({...result,grants:denied.grants},'ops'),[])
  assert.throws(() => applyCommand(result,'ops',suggest),/already/)
  const edited = applyCommand(result,'ops',{type:'saveSkill',id:suggest.id,name:'Renamed',instructions:'Private'})
  assert.throws(() => applyCommand(edited,'ops',suggest),/already/)
  assert.equal(skillSubmissions(edited,'ops')[0].description,'Review')
  assert.throws(() => applyCommand(result,'admin',{type:'declineSkill',id:candidate.id,revision:0}),/changed/)
  const dm = conversations(result,'admin',result.notifications,result.notifications).get('ops')
  assert.deepEqual(dm.messages.map(item => item.id),[state.notifications[0].id])
})

test('the skill history reset removes old reviews once without changing live copies or unrelated notices', async () => {
  const port = sharedStorage()
  const state = agentSeed()
  const early = '2026-10-01T00:00:00Z'
  const createdAt = '2026-10-02T00:00:00Z'
  state.skills = [{id:'source',name:'Count',instructions:'Private edits',userId:'ops',createdAt:early}]
  state.skillCandidates = [{id:'retry',sourceId:'source',name:'Count',submittedBy:'ops',createdAt,
    instructions:'Resubmitted',revision:0,enabledFor:[]}]
  state.workspaceSkills = [{id:'published',sourceId:'other',submittedBy:'finance',submittedName:'Report',
    name:'Daily report',description:'Shared instructions',createdAt:early}]
  const request = {kind:'skills',senderId:'ops',userId:'admin',read:false,message:'Suggested “Count” for the workspace.'}
  const decision = {kind:'skills',senderId:'admin',userId:'ops',read:true,message:'Declined promotion for “Count”.'}
  const active = {...request,id:'notice-8',createdAt}
  const published = {...request,id:'notice-4',senderId:'finance',createdAt:early,message:'Suggested “Report” for the workspace.'}
  const promotion = {...decision,id:'notice-6',userId:'finance',createdAt,message:'Promoted “Report” to the workspace as “Daily report”.'}
  const chat = {id:'notice-5',kind:'chat',senderId:'ops',userId:'admin',read:false,createdAt,message:decision.message}
  state.notifications = [active,promotion,chat,published]
  const old = {...state,version:2,declinedSkills:[
    {id:'old',sourceId:'source',name:'Count',submittedBy:'ops',createdAt:early,description:'Discarded instructions',declinedAt:createdAt},
    {id:'lost',name:'Incomplete',submittedBy:'ops',description:'',declinedAt:createdAt},
  ],notifications:[{...promotion,id:'notice-10',message:'Promoted “Discarded” to the workspace.'},
    {...promotion,id:'notice-9',skill:{action:'promote',name:'Report',workspaceName:'Daily report',workspaceId:'discarded',sourceId:'other'}},
    active,{...request,id:'notice-7',createdAt:early,
    skill:{action:'suggest',candidateId:'discarded',sourceId:'source',name:'Count'}},
    promotion,chat,published,{...decision,id:'notice-3',createdAt:early},
    {...request,id:'notice-2',createdAt:early},{...request,id:'notice-1',createdAt:early,
      skill:{action:'suggest',candidateId:'old',sourceId:'source',name:'Count'}}]}
  port.write(JSON.stringify(old))
  active.skill = {action:'suggest',sourceId:'source',candidateId:'retry',name:'Count'}
  published.skill = {action:'suggest',sourceId:'other',candidateId:'published',name:'Report'}
  promotion.skill = {action:'promote',sourceId:'other',workspaceId:'published',name:'Report',workspaceName:'Daily report'}
  state.skillSubmissions = [{...state.workspaceSkills[0],decision:'promoted',decidedAt:createdAt}]
  const first = createRepository(port)
  const second = createRepository(port)
  assert.deepEqual(first.getSnapshot(),state)
  assert.deepEqual(second.getSnapshot(),state)
  await port.exclusive(() => assert.equal(JSON.parse(port.read()).version,state.version))
  assert.equal(noticeSkill(state,'admin',active),state.skillCandidates[0])
  assert.equal(noticeSkill(state,'admin',published),state.workspaceSkills[0])
  assert.equal(noticeSkill(state,'finance',promotion),state.workspaceSkills[0])
  await first.execute('admin',{type:'declineSkill',id:'retry',revision:0})
  const reloaded = createRepository(port).getSnapshot()
  assert.deepEqual(reloaded.skillSubmissions.map(item => item.decision),['declined','promoted'])
  assert.equal(reloaded.skillSubmissions[0].description,'Resubmitted')
  assert.equal(noticeSkill(reloaded,'admin',active),reloaded.skillSubmissions[0])
  assert.equal(noticeSkill(reloaded,'ops',reloaded.notifications[0]),reloaded.skills[0])
  assert.ok(old.notifications.every(row => row.id !== reloaded.notifications[0].id))
  assert.deepEqual(reloaded.notifications.slice(1),state.notifications)
})

test('version 4 restores decisions once, including packed declines and previously removed promotions', async () => {
  const port = sharedStorage()
  const state = agentSeed()
  const createdAt = '2026-12-01T00:00:00Z'
  const decidedAt = '2026-12-03T00:00:00Z'
  const privateSkill = {id:'source',userId:'ops',name:'Count',instructions:'Private notes',createdAt}
  const moved = {id:'published',sourceId:privateSkill.id,submittedBy:'ops',name:'Boxes',
    instructions:'Draft edits',createdAt,revision:3,enabledFor:['admin']}
  const skill = {action:'promote',workspaceId:moved.id,sourceId:privateSkill.id,name:'Count',workspaceName:'Boxes'}
  const notice = {kind:'skills',senderId:'admin',userId:'ops',createdAt:decidedAt,read:true,skill,message:'Count was promoted to the workspace as Boxes.'}
  port.write(JSON.stringify({...state,version:4,skills:[privateSkill],
    skillCandidates:[moved,{...moved,id:'self',sourceId:'personal',submittedBy:'admin',name:'Direct'},
      {...moved,id:'pending',sourceId:'other',name:'Check'}],
    skillTexts:['Reviewed copy'],declinedSkills:[{id:'archive',sourceId:'stock',submittedBy:'finance',
      name:'Counts',createdAt,declinedAt:'2026-12-02T00:00:00Z',textIndex:0}],
    notifications:[{...notice,id:'recent'}, {...notice,id:'older',createdAt}]}))
  const repo = createRepository(port)
  await port.exclusive(() => {})
  const upgraded = createRepository(port).getSnapshot()
  assert.deepEqual(upgraded,repo.getSnapshot())
  assert.equal(upgraded.version,5)
  assert.ok(!('declinedSkills' in upgraded))
  assert.deepEqual(upgraded.skillSubmissions.map(item => [item.id,item.decision,item.description]),[
    ['published','promoted',''],['archive','declined','Reviewed copy'],['self','promoted','Draft edits'],
  ])
  assert.deepEqual(upgraded.skillCandidates.map(item => item.id),['pending'])
  assert.equal(skillSubmissions(upgraded,'ops')[0].decidedAt,decidedAt)
  assert.equal(skillSubmissions(upgraded,'finance')[0].description,'Reviewed copy')
  assert.equal(noticeSkill(upgraded,'admin',upgraded.notifications[0]),upgraded.skillSubmissions[0])
  assert.equal(noticeSkill(upgraded,'ops',upgraded.notifications[0]),upgraded.skillSubmissions[0])
  await assert.rejects(repo.execute('ops',{type:'suggestSkill',id:privateSkill.id}),/already/)
  await assert.rejects(repo.execute('admin',{type:'declineSkill',id:'published',revision:3}),/changed/)
})

test('declined reviews retain their own identities, instructions and permissions across reloads', async () => {
  const port = sharedStorage()
  port.write(JSON.stringify(agentSeed()))
  const repo = createRepository(port)
  await repo.execute('finance',{type:'saveSkill', name:'Count', instructions:'First submission'})
  const [skill] = repo.getSnapshot().skills
  const suggest = {type:'suggestSkill',id:skill.id}
  await repo.execute('finance',suggest)
  const [proposal] = repo.getSnapshot().notifications
  const [copy] = repo.getSnapshot().skillCandidates
  await repo.execute('admin',{type:'reviewSkill',id:copy.id,revision:0,name:'Count boxes',
    instructions:'Reviewed instructions',enabled:true,publish:false})
  await repo.execute('finance',{type:'saveSkill',id:skill.id,name:'Personal count',instructions:'Private changes'})
  await repo.execute('admin',{type:'declineSkill',id:copy.id,revision:1})
  const [decision] = repo.getSnapshot().notifications
  await assert.rejects(repo.execute('finance',suggest),/already/)
  await repo.execute('ops',{type:'saveSkill',name:'Count',instructions:'A different submission'})
  await repo.execute('ops',{type:'suggestSkill',id:repo.getSnapshot().skills[1].id})
  const [second] = repo.getSnapshot().notifications
  await repo.execute('admin',{type:'declineSkill',id:second.skill.candidateId,revision:0})
  const state = createRepository(port).getSnapshot()
  const [latest,first] = state.skillSubmissions
  assert.deepEqual(skillSubmissions(state,'admin'),[latest,first])
  assert.deepEqual(skillSubmissions(state,'finance'),[first])
  assert.deepEqual(skillSubmissions(state,'ops'),[latest])
  assert.deepEqual(skillSubmissions({...state,workspaceModel:null},'admin'),[])
  assert.equal(first.name,'Count boxes')
  assert.equal(first.description,'Reviewed instructions')
  assert.equal('enabledFor' in first,false)
  assert.equal(noticeSkill(state,'admin',proposal),first)
  assert.equal(noticeSkill(state,'admin',second),latest)
  assert.equal(noticeSkill(state,'finance',proposal),state.skills[0])
  const legacy = {...proposal,skill:undefined,message:'Suggested “Count” for the workspace.'}
  assert.equal(noticeSkill(state,'finance',legacy),undefined)
  assert.equal(noticeSkill(state,'admin',legacy),undefined)
  assert.equal(noticeSkill(state,'finance',decision),state.skills[0])
  assert.equal(noticeSkill(state,'admin',decision),undefined)
  assert.equal(noticeSkill({...state,grants:{...state.grants,admin:['codenameModel']}},'admin',proposal),undefined)
  assert.equal(noticeSkill({...state,workspaceModel:null},'admin',proposal),undefined)
  assert.equal(availableSkills(state,'admin').some(s => s.name === first.name),false)
  assert.throws(() => applyCommand(state,'admin',{type:'reviewSkill',id:first.id,revision:1,publish:true}),/changed/)
  assert.throws(() => applyCommand(state,'admin',{type:'editWorkspaceSkill',id:first.id,revision:1}),/available/)
})

test('a promoted skill keeps its decision, author and identity through edits and deletion', async () => {
  const port = sharedStorage()
  port.write(JSON.stringify(agentSeed()))
  const repo = createRepository(port)
  await repo.execute('ops', {type:'saveSkill', name:'Shift', instructions:'Private'})
  const [personal] = repo.getSnapshot().skills
  const suggest = {type:'suggestSkill', id:personal.id}
  await repo.execute('ops', suggest)
  const [{id, createdAt}] = repo.getSnapshot().skillCandidates
  const review = {type:'reviewSkill', id, revision:0, name:'Review', instructions:'Reviewed', enabled:true, publish:false}
  await repo.execute('admin', review)
  await repo.execute('admin', {...review, revision:1, publish:true})
  await repo.execute('ops', {type:'saveSkill', id:personal.id, name:'My shift', instructions:'Still private'})
  const {skills, notifications} = repo.getSnapshot()
  const origin = {id, createdAt, submittedBy:'ops', submittedName:'Shift', sourceId:personal.id}
  const edit = {type:'editWorkspaceSkill', id, revision:2, name:' Handoff ', instructions:' Updated ',
    submittedBy:'admin', sourceId:'forged'}
  const other = createRepository(port)
  await repo.execute('admin', edit)
  const shared = {...origin, name:'Handoff', description:'Updated', revision:3}
  assert.deepEqual(createRepository(port).getSnapshot().workspaceSkills, [shared])
  const remove = {type:'deleteWorkspaceSkill', id, revision:3}
  for (const command of [edit,remove]) {
    await assert.rejects(other.execute('admin', {...command, revision:2}), /changed/)
  }
  await assert.rejects(repo.execute('admin',{...remove,type:'returnSkillToReview'}),/Unknown/)
  const [decision,proposal] = notifications
  assert.equal(noticeSkill(repo.getSnapshot(),'admin',proposal).name,'Handoff')
  assert.equal(noticeSkill(repo.getSnapshot(),'ops',decision).name,'Handoff')
  const [record] = repo.getSnapshot().skillSubmissions
  assert.deepEqual(record,{...origin, name:'Review', description:'Reviewed', decision:'promoted', decidedAt:decision.createdAt})
  await repo.execute('admin', remove)
  const removed = createRepository(port).getSnapshot()
  assert.deepEqual(removed.workspaceSkills, [])
  assert.deepEqual(removed.skillCandidates, [])
  assert.deepEqual(removed.skills, skills)
  assert.deepEqual(removed.notifications, notifications)
  assert.deepEqual(removed.skillSubmissions,[record])
  assert.equal(noticeSkill(removed,'admin',proposal),removed.skillSubmissions[0])
  assert.equal(noticeSkill(removed,'ops',proposal),removed.skills[0])
  for (const userId of ['admin','ops']) {
    assert.equal(noticeSkill(removed,userId,decision),removed.skillSubmissions[0])
    assert.deepEqual(skillSubmissions(removed,userId),[record])
  }
  for (const actor of ['admin','ops','finance']) {
    assert.ok(!availableSkills(removed,actor).some(item => item.id === id))
  }
  await assert.rejects(other.execute('ops',suggest),/already/)
  await assert.rejects(repo.execute('admin',review),/changed/)
  await assert.rejects(repo.execute('admin',remove),/available/)
  await repo.execute('admin',{type:'createWorkspaceSkill',name:'Handoff',instructions:'Different skill'})
  assert.equal(noticeSkill(repo.getSnapshot(),'ops',decision).description,'Reviewed')
})

test('only current permanent admins with Agent access can manage promoted skills', () => {
  let state = applyCommand(agentSeed(), 'admin', {type:'saveSkill', name:'Checklist', instructions:'Inspect'})
  state = applyCommand(state, 'admin', {type:'suggestSkill', id:state.skills[0].id})
  state = applyCommand(state, 'admin', {type:'createWorkspaceSkill', name:'Direct', instructions:'Example'})
  state = applyCommand(state, 'admin', {type:'delegate', userId:'finance', minutes:5, permissions:['admin']})
  const [shared, direct] = state.workspaceSkills
  const edit = {type:'editWorkspaceSkill', id:shared.id, revision:0, name:'Checklist', instructions:'Changed'}
  const remove = {type:'deleteWorkspaceSkill', id:shared.id, revision:0}
  const denied = structuredClone(state)
  denied.grants.admin = ['admin']
  for (const command of [edit,remove]) {
    for (const actor of ['ops','finance']) assert.throws(() => applyCommand(state, actor, command), /administrator/)
    assert.throws(() => applyCommand(denied, 'admin', command), /administrator/)
    assert.throws(() => applyCommand(state, 'admin', {...command, revision:undefined}), /changed/)
    for (const id of ['feedback',feedbackSkill.id,direct.id,'missing','workspace:' + shared.id]) {
      assert.throws(() => applyCommand(state, 'admin', {...command, id}), /available/)
    }
  }
  for (const name of [' FeEdBaCk ', 'DIRECT']) assert.throws(() => applyCommand(state, 'admin', {...edit, name}), /already/)
  assert.throws(() => applyCommand(state, 'admin', {...edit, instructions:' '}), /instructions/)
  assert.throws(() => applyCommand(state, 'admin', {...edit, name:'X'.repeat(81)}), /Shorten/)
  assert.equal(applyCommand(state, 'admin', edit).workspaceSkills[0].description, 'Changed')
  const removed = applyCommand(state, 'admin', remove)
  assert.deepEqual(removed.workspaceSkills,[direct])
  assert.deepEqual(removed.skillSubmissions,state.skillSubmissions)
  assert.throws(() => applyCommand(removed,'admin',{type:'suggestSkill',id:shared.sourceId}),/already/)
  assert.deepEqual(state.workspaceSkills, [shared, direct])
})

test('legacy promoted skills recover only known authors and remain independent of deleted originals', async () => {
  const state = agentSeed()
  state.skills = [{id:'source', userId:'ops', name:'Private rename', instructions:'Private'}]
  state.workspaceSkills = [{id:'copy', sourceId:'source', name:'Published', description:'Shared'}]
  const port = sharedStorage()
  port.write(JSON.stringify({...state,version:4}))
  await createRepository(port).execute('ops', {type:'deleteSkill', id:'source'})
  const repo = createRepository(port)
  const [copy] = repo.getSnapshot().skillSubmissions
  assert.equal(copy.submittedBy,'ops')
  assert.equal(copy.name,'Published')
  assert.equal(copy.description,'Shared')
  await repo.execute('admin',{type:'editWorkspaceSkill',id:'copy',revision:0,name:'New',instructions:'Updated'})
  await repo.execute('admin',{type:'removeUser',userId:'ops'})
  const result = createRepository(port).getSnapshot()
  assert.equal(result.workspaceSkills[0].submittedBy,'ops')
  assert.deepEqual(skillSubmissions(result,'admin'),[copy])
  assert.deepEqual(skillSubmissions(result,'ops'),[])
  assert.deepEqual(result.skills,[])
  const other = sharedStorage()
  other.write(JSON.stringify({...state,version:4,skills:[]}))
  const orphan = createRepository(other).getSnapshot()
  assert.equal(orphan.skillSubmissions[0].submittedBy,undefined)
  assert.deepEqual(skillSubmissions(orphan,'ops'),[])
  assert.deepEqual(orphan.notifications,[])
})

test('permanent admins publish directly or create workspace skills without reviews or notices', () => {
  const create = {type:'createWorkspaceSkill', name:'Handoff', instructions:'Summarize open orders'}
  let state = applyCommand(agentSeed(), 'admin', {...create, type:'saveSkill'})
  const personal = state.skills[0]
  const promote = {type:'suggestSkill', id:personal.id}
  state = applyCommand(state, 'admin', promote)
  assert.deepEqual(state.skills, [personal])
  assert.notEqual(state.workspaceSkills[0].id, personal.id)
  assert.equal(state.workspaceSkills[0].sourceId, personal.id)
  assert.throws(() => applyCommand(state, 'admin', promote), /already/)
  assert.throws(() => applyCommand(state, 'admin', create), /already/)
  assert.throws(() => applyCommand(state, 'admin', {...create, name:'feedback'}), /already/)
  assert.throws(() => applyCommand(state, 'ops', {...create, name:'Direct'}), /administrator/)
  state = applyCommand(state, 'admin', {...create, name:'Direct'})
  assert.equal(state.workspaceSkills[1].description, create.instructions)
  assert.deepEqual(state.skillSubmissions.map(item => item.id),[state.workspaceSkills[0].id])
  assert.equal(state.skillSubmissions[0].submittedBy,'admin')
  assert.equal(state.skills.length, 1)
  assert.deepEqual(state.skillCandidates ?? [], [])
  assert.deepEqual(state.notifications, [])
  state = applyCommand(state, 'admin', {type:'delegate', userId:'ops', minutes:10, permissions:['admin']})
  assert.throws(() => applyCommand(state, 'ops', {...create, name:'Restricted'}), /administrator/)
})

test('pre-model snapshots keep role eligibility but default to AI off', async () => {
  const port = sharedStorage()
  const legacy = createSeed()
  delete legacy.workspaceModel
  delete legacy.explicitModelGrants
  const old = items => items.filter(item => !item.endsWith('Model'))
  for (const role of legacy.defaultRoles) role.permissions = old(role.permissions)
  for (const id in legacy.grants) legacy.grants[id] = old(legacy.grants[id])
  legacy.customRoles.push({id:'custom-1', name:'Buyer', permissions:['request']})
  port.write(JSON.stringify(legacy))
  const repo = createRepository(port)
  const state = repo.getSnapshot()
  assert.equal(state.workspaceModel, null)
  assert.deepEqual(state.customRoles, legacy.customRoles)
  for (const id of ['admin', 'ops', 'finance']) {
    assert.equal(canUseAgent(state,id),false)
    assert.equal(state.grants[id].includes('codenameModel'),id === 'admin')
    assert.equal(state.grants[id].includes('workspaceModel'),id === 'admin')
  }
  await repo.execute('admin',{type:'setWorkspaceModel',configuration:configuration()})
  assert.equal(can(createRepository(port).getSnapshot(),'ops','codenameModel'),false)
  assert.equal(can(createRepository(port).getSnapshot(),'admin','codenameModel'),true)
})

test('profile changes are scoped to the actor, validated and cleared on removal', () => {
  const photo = 'data:image/jpeg;base64,/9j/4AAQ'
  const command = {type: 'updateProfile', phone: '5135550110', photo}
  const next = applyCommand(initial, 'ops', command)
  const ops = state => state.users.find(user => user.id === 'ops')
  assert.equal(ops(next).phone, command.phone)
  assert.equal(ops(next).photo, photo)
  assert.equal(ops(initial).phone, undefined)
  assert.deepEqual(next.users.slice(1), initial.users.slice(1))
  assert.deepEqual(next.grants, initial.grants)
  assert.throws(() => applyCommand(initial, 'missing', command))
  for (const phone of [
    'abc', '123', '5135550', '513555012', '51355501234', '513 555 0110', '513555o110', null, 5135550110,
    '0000000000', '1135550110', '5131550110',
  ]) {
    assert.throws(() => applyCommand(next, 'ops', {...command, phone}), {message:'Please enter a valid phone number.'})
  }
  assert.equal(ops(applyCommand(next, 'ops', {type: 'updateProfile', photo: null})).phone, command.phone)
  assert.equal(ops(applyCommand(initial, 'ops', {type: 'updateProfile', photo})).photo, photo)
  for (const invalid of ['https://example.com', 'data:image/svg+xml;base64,abcd', photo + 'a'.repeat(100000)]) {
    assert.throws(() => applyCommand(next, 'ops', {...command, photo: invalid}), /photo/)
  }
  const cleared = applyCommand(next, 'ops', {type: 'updateProfile', phone: '', photo: null})
  assert.deepEqual(ops(cleared), ops(initial))
  const removed = applyCommand(next, 'admin', {type: 'removeUser', userId: 'ops'})
  assert.deepEqual(ops(removed), ops(initial))
})

test('delegation overlays workspace management only and expires at the deadline', () => {
  const start = Date.parse('2026-12-11T14:00:00Z')
  const at = ms => new Date(start + ms).toISOString()
  const grant = {type: 'delegate', userId: 'ops', minutes: 1, permissions: ['admin']}
  const baseline = applyCommand(initial, 'admin', {type: 'permissions', userId: 'ops', permissions: ['fulfill']})
  for (const minutes of [0, -1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => applyCommand(baseline, 'admin', {...grant, minutes}, at(0)))
  }
  for (const userId of ['admin', 'unknown']) assert.throws(() => applyCommand(baseline, 'admin', {...grant, userId}, at(0)))
  const state = applyCommand(baseline, 'admin', grant, at(0))
  assert.deepEqual(state.grants, baseline.grants)
  assert.deepEqual(state.users, baseline.users)
  assert.equal(can(state, 'ops', 'admin', start - 1), false)
  assert.equal(can(state, 'ops', 'admin', start), true)
  for (const permission of ['request', 'finance', 'review', 'funding']) assert.equal(can(state, 'ops', permission, start), false)
  const add = {type: 'addRole', name: 'Temporary test', permissions: []}
  const updated = applyCommand(state, 'ops', add, at(59999))
  assert.equal(updated.customRoles.at(-1).name, add.name)
  assert.equal(can(updated, 'ops', 'admin', start + 60000), false)
  assert.throws(() => applyCommand(updated, 'ops', {...add, name: 'Expired'}, at(60000)), /permission/)
  assert.equal(can(updated, 'ops', 'fulfill', start + 60000), true)
  assert.equal(can(updated, 'ops', 'request', start + 60000), false)
})

test('delegation adds only selected permissions, including outside the saved role', () => {
  const at = '2026-12-12T10:00:00.000Z'
  const now = Date.parse(at)
  const grant = {type: 'delegate', userId: 'ops', minutes: 10}
  for (const permissions of [undefined, [], ['unknown'], ['fulfill'], ['review'], ['funding']]) {
    assert.throws(() => applyCommand(initial, 'admin', {...grant, permissions}, at))
  }
  const read = applyCommand(initial, 'admin', {...grant, permissions: ['finance']}, at)
  assert.deepEqual(read.delegation.permissions, ['finance'])
  assert.ok(getFinance(read, 'ops', now))
  for (const item of ['admin', 'review', 'funding']) assert.equal(can(read, 'ops', item, now), false)
  assert.throws(() => applyCommand(read, 'ops', {type: 'addRole', name: 'Buyer', permissions: []}, at))
  const funding = {type: 'financing', amountCents: 100, purpose: 'Test', lenderId: 'meridian-capital'}
  assert.throws(() => applyCommand(read, 'ops', funding, at), /permission/)
  const write = applyCommand(initial, 'admin', {...grant, permissions: ['finance', 'funding', 'review']}, at)
  assert.equal(applyCommand(write, 'ops', funding, at).financing.length, initial.financing.length + 1)
  assert.equal(can(write, 'ops', 'review', now), true)
  assert.throws(() => applyCommand(write, 'ops', funding, '2026-12-12T10:10:00Z'), /permission/)
  assert.throws(() => getFinance(write, 'ops', now + 600000))
  const buyer = applyCommand(initial, 'admin', {...grant, userId: 'finance', permissions: ['request']}, at)
  assert.equal(applyCommand(buyer, 'finance', request, at).orders.length, initial.orders.length + 1)
  assert.equal(can(buyer, 'finance', 'fulfill', now), false)
  assert.equal(can(buyer, 'finance', 'request', now + 600000), false)
  assert.deepEqual(buyer.grants, initial.grants)
})

test('temporary approvals can rely on saved finance access only while it is available', () => {
  const change = {type: 'permissions', userId: 'finance', permissions: ['finance']}
  const saved = applyCommand(initial, 'admin', change)
  const state = applyCommand(saved, 'admin', {type: 'delegate', userId: 'finance', minutes: 5, permissions: ['review']})
  assert.equal(can(state, 'finance', 'review'), true)
  assert.equal(can(state, 'finance', 'funding'), false)
  const revoked = applyCommand(state, 'admin', {...change, permissions: []})
  assert.equal(can(revoked, 'finance', 'review'), false)
  assert.equal(can(revoked, 'finance', 'finance'), false)
})

test('delegation reminders follow effective permissions when permanent access changes', () => {
  const change = {type: 'permissions', userId: 'ops', permissions: ['fulfill']}
  const baseline = applyCommand(initial, 'admin', change)
  const grant = applyCommand(baseline, 'admin', {type: 'delegate', userId: 'ops', minutes: 15, permissions: ['request']})
  assert.equal(permissionSource(grant, 'ops', 'request'), 'delegated')
  assert.equal(permissionSource(grant, 'ops', 'fulfill'), 'saved')
  assert.equal(permissionSource(grant, 'finance', 'request'), undefined)
  assert.equal(permissionSource(grant, 'ops', 'request', grant.delegation.expiresAt), undefined)
  const permanent = applyCommand(grant, 'admin', {...change, permissions: ['request', 'fulfill']})
  assert.equal(permissionSource(permanent, 'ops', 'request'), 'saved')
  assert.equal(permissionSource(applyCommand(permanent, 'admin', change), 'ops', 'request'), 'delegated')
})

test('delegation edits preserve identity, replace permissions and use the original start', () => {
  const start = Date.parse('2026-12-12T12:00:00Z')
  const at = minutes => new Date(start + minutes * 60000).toISOString()
  const original = applyCommand(initial, 'admin', {type: 'delegate', userId: 'ops', minutes: 60, permissions: ['admin']}, at(0))
  const {id, revision} = original.delegation
  const edit = {type: 'editDelegation', id, revision, minutes: 60, permissions: ['finance']}
  for (const actor of ['ops', 'finance']) assert.throws(() => applyCommand(original, actor, edit, at(10)))
  for (const minutes of [0, 1.2, 5, 10, Infinity]) assert.throws(() => applyCommand(original, 'admin', {...edit, minutes}, at(10)))
  for (const permissions of [[], ['funding'], ['request'], ['other']]) {
    assert.throws(() => applyCommand(original, 'admin', {...edit, permissions}, at(10)))
  }
  assert.throws(() => applyCommand(original, 'admin', {...edit, id: 'different'}, at(10)))
  assert.throws(() => applyCommand(original, 'admin', {...edit, minutes: 90}, at(60)))
  const ended = applyCommand(original, 'admin', {type: 'endDelegation', id}, at(8))
  assert.throws(() => applyCommand(ended, 'admin', edit, at(10)))
  const updated = applyCommand(original, 'admin', edit, at(10))
  assert.deepEqual(updated.delegation, {...original.delegation, permissions: ['finance'], revision: 1})
  assert.deepEqual(updated.grants, initial.grants)
  assert.equal(updated.notifications.length, original.notifications.length + 1)
  assert.equal(updated.notifications[0].userId, 'ops')
  assert.equal(updated.notifications[0].kind, 'profile')
  assert.equal(can(updated, 'ops', 'admin', Date.parse(at(10))), false)
  assert.equal(can(updated, 'ops', 'finance', Date.parse(at(10))), true)
  assert.throws(() => applyCommand(updated, 'admin', {...edit, minutes: 90}, at(11)), /changed/)
  const extended = applyCommand(updated, 'admin', {...edit, revision: 1, minutes: 90}, at(11))
  assert.equal(extended.delegation.expiresAt, Date.parse(at(90)))
  assert.equal(can(extended, 'ops', 'finance', Date.parse(at(65))), true)
  const shorter = applyCommand(extended, 'admin', {...edit, revision: 2, minutes: 15}, at(12))
  assert.equal(shorter.delegation.expiresAt, Date.parse(at(15)))
  assert.equal(can(shorter, 'ops', 'finance', Date.parse(at(15))), false)
  assert.equal(can(shorter, 'ops', 'request', Date.parse(at(15))), true)
})

test('previously saved delegations retain only their original management scope', () => {
  const port = sharedStorage()
  const delegation = {id: 'legacy', grantedBy: 'admin', userId: 'ops', startsAt: Date.now(), expiresAt: Date.now() + 60000}
  port.write(JSON.stringify({...initial, delegation}))
  const state = createRepository(port).getSnapshot()
  assert.deepEqual(state.delegation.permissions, ['admin'])
  assert.equal(can(state, 'ops', 'admin'), true)
  assert.equal(can(state, 'ops', 'finance'), false)
})

test('delegates cannot pass on management, change their own role or control admins', () => {
  const grant = {type: 'delegate', userId: 'ops', minutes: 30, permissions: ['admin']}
  const state = applyCommand(initial, 'admin', grant)
  const end = {type: 'endDelegation', id: state.delegation.id}
  assert.throws(() => applyCommand(initial, 'ops', {...grant, userId: 'finance'}))
  assert.throws(() => applyCommand(state, 'admin', {...grant, userId: 'finance'}))
  for (const action of [
    {...grant, userId: 'finance'}, end, {type: 'removeUser', userId: 'admin'},
    {type: 'permissions', userId: 'ops', role: 'finance', permissions: ['finance']},
    {type: 'addUser', name: 'New admin', email: 'new@example.com', role: 'admin', permissions: rolePermissions.admin},
    {type: 'editRole', roleId: 'operations', name: 'Operations', permissions: []},
  ]) assert.throws(() => applyCommand(state, 'ops', action))
  const removed = applyCommand(state, 'admin', {type: 'removeUser', userId: 'ops'})
  assert.equal(can(removed, 'ops', 'admin'), false)
  const ended = applyCommand(state, 'admin', end)
  assert.equal(can(ended, 'ops', 'admin'), false)
  assert.deepEqual(ended.grants, initial.grants)
  const fresh = applyCommand(ended, 'admin', grant)
  assert.throws(() => applyCommand(fresh, 'admin', end))
})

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
  assert.ok(state.notifications.some(row => row.userId === 'finance' && row.kind === 'review' && row.orderId === id))
  state = applyCommand(state, 'finance', decide(id, 'approved'))
  assert.ok(state.notifications.some(row => row.userId === 'ops' && row.kind === 'order' && row.orderId === id))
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

test('People access requires each view grant, including after migration and during delegation', () => {
  const port = sharedStorage()
  const legacy = createSeed()
  legacy.grants.admin = legacy.grants.admin.filter(item => !item.startsWith('people.'))
  port.write(JSON.stringify(legacy))
  const restored = createRepository(port).getSnapshot()
  assert.deepEqual(restored.defaultRoles, legacy.defaultRoles)
  const paths = ['org-chart', 'onboarding', 'hiring', 'time-tracking', 'employees']
  assert.equal(getPeople(restored, 'admin', 'unknown'), null)
  for (const path of paths) {
    assert.equal(getPeople(restored, 'admin', path).path, path)
    for (const user of ['ops', 'finance']) assert.equal(getPeople(restored, user, path), null)
    const permissions = ['people.' + path + '.read']
    assert.throws(() => applyCommand(restored, 'admin', {type:'permissions', userId:'ops', permissions}), /available/)
    const grant = applyCommand(restored, 'admin', {type:'delegate', userId:'ops', permissions, minutes:1})
    const {startsAt, expiresAt} = grant.delegation
    for (const other of paths) {
      assert.equal(Boolean(getPeople(grant, 'ops', other, startsAt)), path === other)
    }
    assert.equal(getPeople(grant, 'ops', path, expiresAt), null)
  }
  const manager = applyCommand(restored, 'admin', {type:'delegate', userId:'finance', permissions:['admin'], minutes:1})
  for (const path of paths) assert.equal(getPeople(manager, 'finance', path), null)
})

test('People reads project active members and separate email, clock status and role eligibility', () => {
  const state = createSeed()
  Object.assign(state.users[0], {email:'alex@example.com', phone:'5551111234', clockedIn:false})
  state.users[1].clockedIn = true
  const removed = applyCommand(state, 'admin', {type:'removeUser', userId:'finance'})
  const chart = getPeople(removed, 'admin', 'org-chart')
  assert.deepEqual(chart.members.map(member => member.id), ['ops', 'admin'])
  for (const field of ['email', 'phone', 'clockedIn']) assert.ok(!(field in chart.members[0]))
  assert.deepEqual(getPeople(removed, 'admin', 'time-tracking').records, [{id:'ops', name:'Alex Morgan', clockedIn:false}])
  const eligible = applyCommand(removed, 'admin', {type:'addRole', name:'Team', permissions:['people.employees.read']})
  const role = eligible.customRoles[0]
  const assign = {type:'permissions', userId:'ops', role:role.id}
  const member = applyCommand(eligible, 'admin', {...assign, permissions:[]})
  assert.equal(getPeople(member, 'ops', 'employees'), null)
  const granted = applyCommand(member, 'admin', {...assign, permissions:role.permissions})
  const employees = getPeople(granted, 'ops', 'employees').members
  assert.deepEqual(employees.map(person => person.id), ['ops', 'admin'])
  assert.equal(employees[0].title, 'Team')
  assert.equal(employees[0].email, 'alex@example.com')
  for (const field of ['phone', 'clockedIn']) assert.ok(!(field in employees[0]))
  assert.equal(getPeople(granted, 'ops', 'org-chart'), null)
  const revoked = applyCommand(granted, 'admin', {type:'editRole', roleId:role.id, name:role.name, permissions:[]})
  assert.equal(getPeople(revoked, 'ops', 'employees'), null)
})

const viewChart = 'people.org-chart.read'
const editChart = 'people.org-chart.edit'
const placeMember = (userId, x, y) => ({type:'placeOrgMember', userId, x, y})
const reportTo = (userId, parentId) => ({type:'setOrgParent', userId, parentId})

test('org chart editing requires effective view access for roles, users and temporary grants', () => {
  const role = {type:'addRole', name:'Chart editors', permissions:[viewChart, editChart]}
  const assign = {type:'permissions', userId:'ops', permissions:[viewChart]}
  const delegate = {type:'delegate', userId:'ops', minutes:1, permissions:[editChart]}
  assert.throws(() => applyCommand(initial, 'admin', {...role, permissions:[editChart]}), /View org chart/)
  assert.throws(() => applyCommand(initial, 'admin', delegate), /View org chart/)
  const eligible = applyCommand(initial, 'admin', role)
  assign.role = eligible.customRoles[0].id
  assert.throws(() => applyCommand(eligible, 'admin', {...assign, permissions:[editChart]}), /View org chart/)
  const viewer = applyCommand(eligible, 'admin', assign)
  assert.equal(getPeople(viewer, 'ops', 'org-chart').canEdit, false)
  for (const command of [placeMember('admin', 0, 0), reportTo('ops', 'admin'), {type:'removeOrgMember', userId:'ops'}]) {
    assert.throws(() => applyCommand(viewer, 'ops', command), /permission/)
  }
  const temporary = applyCommand(viewer, 'admin', delegate)
  const {startsAt, expiresAt} = temporary.delegation
  assert.equal(getPeople(temporary, 'ops', 'org-chart', startsAt).canEdit, true)
  assert.equal(getPeople(temporary, 'ops', 'org-chart', expiresAt).canEdit, false)
  assert.throws(() => applyCommand(temporary, 'ops', placeMember('admin', 0, 0), new Date(expiresAt).toISOString()), /permission/)
  const revoked = applyCommand(temporary, 'admin', {...assign, permissions:[]})
  assert.equal(getPeople(revoked, 'ops', 'org-chart'), null)
  assert.equal(can(revoked, 'ops', editChart, startsAt), false)
})

test('org chart placements are shared, restored and protected against stale editor grants', async () => {
  const port = sharedStorage()
  const legacy = createSeed()
  legacy.grants.admin = legacy.grants.admin.filter(item => item !== editChart)
  legacy.defaultRoles[0].permissions.push(viewChart)
  legacy.grants.ops.push(viewChart)
  port.write(JSON.stringify(legacy))
  const admin = createRepository(port)
  const chart = getPeople(admin.getSnapshot(), 'admin', 'org-chart')
  assert.equal(chart.canEdit, true)
  assert.deepEqual(chart.nodes, [])
  assert.equal(getPeople(admin.getSnapshot(), 'ops', 'org-chart').canEdit, false)
  const role = {type:'editRole', roleId:'operations', name:'Operations', permissions:[viewChart, editChart]}
  await admin.execute('admin', role)
  assert.equal(getPeople(admin.getSnapshot(), 'ops', 'org-chart').canEdit, false)
  await admin.execute('admin', {type:'permissions', userId:'ops', permissions:role.permissions})
  const editor = createRepository(port)
  assert.equal(getPeople(editor.getSnapshot(), 'ops', 'org-chart').canEdit, true)
  await admin.execute('admin', placeMember('admin', 0, -20))
  await editor.execute('ops', placeMember('finance', -100, 50.5))
  await editor.execute('ops', reportTo('finance', 'admin'))
  await admin.execute('admin', {...role, permissions:[viewChart]})
  await assert.rejects(editor.execute('ops', placeMember('admin', 100, 0)), /permission/)
  const restored = getPeople(createRepository(port).getSnapshot(), 'ops', 'org-chart')
  assert.equal(restored.canEdit, false)
  assert.deepEqual(restored.nodes, [{userId:'admin', x:0, y:-20}, {userId:'finance', x:-100, y:50.5, parentId:'admin'}])
})

test('org chart uses one placement and one manager per member and keeps reporting lines on move', () => {
  const edit = (state, command) => applyCommand(state, 'admin', command)
  const root = edit(initial, placeMember('admin', 0, 0))
  for (const command of [placeMember('unknown', 0, 1), placeMember('ops', Infinity, 0), placeMember('ops', -1_000_001, 2),
    placeMember('ops', 0, NaN), placeMember('ops', 0, '1'), reportTo('ops', 'admin'), reportTo('admin', 'finance'),
    reportTo('admin', 'admin'), reportTo('admin', undefined)]) assert.throws(() => edit(root, command))
  const equal = edit(root, placeMember('finance', 200, 0))
  assert.throws(() => edit(equal, reportTo('finance', 'admin')), /above/)
  const placed = edit(edit(equal, placeMember('finance', 30, 100)), placeMember('ops', 0, 200))
  assert.throws(() => edit(placed, reportTo('admin', 'ops')), /above/)
  const siblings = edit(edit(placed, reportTo('ops', 'admin')), reportTo('finance', 'admin'))
  const reassigned = edit(siblings, reportTo('ops', 'finance'))
  assert.equal(siblings.orgChart[2].parentId, 'admin')
  assert.equal(reassigned.orgChart[2].parentId, 'finance')
  assert.deepEqual(edit(reassigned, reportTo('ops', null)).orgChart[2], placed.orgChart[2])
  const moved = edit(reassigned, placeMember('ops', 20, -100))
  assert.deepEqual(moved.orgChart[2], {userId:'ops', x:20, y:-100, parentId:'finance'})
  assert.throws(() => edit(moved, reportTo('admin', 'ops')), /cycle/)
  const withoutManager = [placed.orgChart[0], placed.orgChart[2]]
  assert.deepEqual(edit(reassigned, {type:'removeOrgMember', userId:'finance'}).orgChart, withoutManager)
  const removed = edit(reassigned, {type:'removeUser', userId:'finance'})
  assert.deepEqual(removed.orgChart, withoutManager)
  assert.throws(() => edit(removed, placeMember('finance', 0, 100)), /current workspace member/)
})

test('org chart restoration drops stale, cyclic and invalid data without losing good placements', () => {
  const port = sharedStorage()
  const state = createSeed()
  state.orgChart = [null, {userId:'other', x:0, y:0}, {userId:'finance', x:null, y:30},
    {userId:'ops', x:1, y:1, parentId:'admin', phone:'not a chart field'},
    {userId:'admin', x:2, y:0, parentId:'ops'}, {userId:'ops', x:55, y:55},
    {userId:'finance', x:2, y:1, parentId:'other'}]
  port.write(JSON.stringify(state))
  assert.deepEqual(createRepository(port).getSnapshot().orgChart, [
    {userId:'ops', x:1, y:1, parentId:'admin'}, {userId:'admin', x:2, y:0}, {userId:'finance', x:2, y:1},
  ])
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
  const submitted = applyCommand(initial, 'ops', request)
  const notice = submitted.notifications.find(row => row.userId === 'finance')
  const read = { type: 'read', notificationId: notice.id }
  assert.throws(() => applyCommand(submitted, 'ops', read))
  const state = applyCommand(submitted, 'finance', read)
  assert.equal(state.notifications.find(row => row.id === notice.id).read, true)
  assert.equal(notice.read, false)
})

test('marking a group read commits once and leaves hidden channels and new arrivals intact', async () => {
  const state = createSeed()
  state.notifications = ['a','b','new','other','operational'].map(id => ({
    id, userId:id === 'other' ? 'ops' : 'admin', kind:id === 'operational' ? 'profile' : 'skills',
    message:id, createdAt:'2026-12-01T00:00:00Z', read:false,
  }))
  const port = sharedStorage()
  port.write(JSON.stringify(state))
  const repo = createRepository(port)
  let changes = 0
  const stop = repo.subscribe(() => changes++)
  const before = repo.getSnapshot()
  const mark = (...notificationIds) => repo.execute('admin', {type:'readMany', notificationIds})
  await assert.rejects(mark('a','other'), /unavailable/)
  await assert.rejects(mark('a','missing'), /unavailable/)
  assert.equal(repo.getSnapshot(), before)
  await mark('a','b','a')
  assert.equal(changes, 1)
  assert.deepEqual(JSON.parse(port.read()).notifications.filter(n => n.read).map(n => n.id), ['a','b'])
  assert.equal(before.notifications[0].read, false)
  assert.equal(repo.getSnapshot().notifications[2], before.notifications[2])
  stop()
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
  assert.ok(state.notifications.some(row => row.userId === 'finance' &&
    row.kind === 'financing' && row.financingId === state.financing[0].id))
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

test('empty demo history replaces prior chats and notifications once across all profiles', async () => {
  const port = sharedStorage()
  const clean = createSeed()
  assert.deepEqual(clean.agentChats, [])
  assert.deepEqual(clean.notifications, [])
  clean.accent = 'Blue'
  const previous = {...clean, version:1,
    agentChats:clean.users.map(({id}) => ({id, userId:id, title:'Old chat', messages:[]})),
    notifications:clean.users.map(({id}) => ({id, userId:id, kind:'profile', message:'Old notice', read:id === 'admin'})),
  }
  port.write(JSON.stringify(previous))
  const first = createRepository(port)
  const other = createRepository(port)
  assert.deepEqual(first.getSnapshot(), clean)
  assert.deepEqual(other.getSnapshot(), clean)
  await port.exclusive(() => assert.deepEqual(JSON.parse(port.read()), clean))
  port.write(JSON.stringify({...clean, agentChats:[{id:'new', userId:'ops', title:'New order', messages:[]}]}))
  await other.execute('ops', request)
  const saved = createRepository(port).getSnapshot()
  assert.deepEqual(saved.agentChats.map(chat => chat.id), ['new'])
  assert.ok(saved.notifications.length > 0)
  assert.ok(saved.notifications.every(row => row.kind === 'review'))
})

test('a pending history reset cannot overwrite another tab or a newer command', async () => {
  const port = sharedStorage()
  const old = {...createSeed(), version:1, notifications:[{message:'Old'}]}
  delete old.agentChats
  port.write(JSON.stringify(old))
  const repo = createRepository(port)
  const newer = applyCommand(initial, 'ops', request)
  port.write(JSON.stringify(newer))
  await port.exclusive(() => assert.deepEqual(JSON.parse(port.read()), newer))
  assert.deepEqual(repo.getSnapshot(), newer)
})

test('mounted views share workspace reads and check again after the last one closes', () => {
  const port = sharedStorage()
  let reads = 0
  const repo = createRepository({...port, read() { reads++; return port.read() }})
  const stop = repo.subscribe(() => {})
  const initialReads = reads
  const other = repo.subscribe(() => {})
  assert.equal(reads, initialReads)
  stop()
  other()
  port.write(JSON.stringify(applyCommand(initial, 'ops', request)))
  const close = repo.subscribe(() => {})
  assert.equal(reads, initialReads + 1)
  assert.equal(repo.getSnapshot().orders.length, initial.orders.length + 1)
  close()
})

test('unchanged branches and rows survive local commands and cross-tab inserts', async () => {
  const port = sharedStorage()
  port.write(JSON.stringify(applyCommand(initial, 'ops', request)))
  const first = createRepository(port)
  const second = createRepository(port)
  const before = first.getSnapshot()
  const otherBefore = second.getSnapshot()
  await first.execute('ops', request)
  port.flush()
  for (const [previous, next] of [[before, first.getSnapshot()], [otherBefore, second.getSnapshot()]]) {
    for (const key of ['users', 'grants', 'defaultRoles', 'preferred', 'financing']) {
      assert.equal(next[key], previous[key])
    }
    assert.notEqual(next.orders, previous.orders)
    assert.equal(next.orders[1], previous.orders[0])
    assert.equal(next.notifications.at(-1), previous.notifications.at(-1))
    assert.equal(previous.orders.length, initial.orders.length + 1)
  }
  const saved = first.getSnapshot()
  const notice = saved.notifications[0]
  await first.execute(notice.userId, {type: 'read', notificationId: notice.id})
  const read = first.getSnapshot()
  assert.equal(read.orders, saved.orders)
  assert.equal(read.notifications[1], saved.notifications[1])
  assert.equal(read.notifications[0].read, true)
  assert.equal(notice.read, false)
})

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
    first.execute('finance', decide(first.getSnapshot().orders[0].id, 'approved')),
    second.execute('finance', { ...decide(first.getSnapshot().orders[0].id, 'declined'), note: 'Use a smaller lot.' }),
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

test('global shortcuts are opt-in and use the current platform only for presentation', () => {
  for (const raw of [null, '{}', 'invalid', '[]', '{"metaKey":true,"ctrlKey":true}']) {
    assert.deepEqual(parseShortcuts(raw), {bindings:{}, modes:{}})
  }
  for (const key of ['A','M','N','S','K']) {
    assert.equal(allowed('Mod+' + key), true)
    assert.equal(ariaShortcut('Mod+' + key, true), 'Meta+' + key)
    assert.equal(ariaShortcut('Mod+' + key, false), 'Control+' + key)
    assert.equal(shortcutLabel('Mod+' + key, true), '⌘ ' + key)
    assert.equal(shortcutLabel('Mod+' + key, false), 'Ctrl+' + key)
  }
  for (const value of ['Ctrl+K', 'Meta+K', 'Control+K', 'Mod+Mod+K', 'Mod+G+K', 'Mod+W', 'Tab', 'N+G']) {
    assert.equal(allowed(value), false, value)
  }
})

test('legacy shortcuts migrate to portable combinations and keep only compatible triggers', () => {
  const saved = parseShortcuts(JSON.stringify({
    notifications:'Alt+N', agent:'Meta+K', messages:'Control+M', preferences:'Alt+Meta+Shift+B',
    guide:'Control+K', search:'/', sort:'G+N', metaKey:true, ctrlKey:false,
    modes:{notifications:'Release',agent:'Hold',messages:'Release',sort:'Hold',filter:'Hold'}
  }))
  assert.deepEqual(saved.bindings, {
    notifications:'Alt+N', agent:'Mod+K', messages:'Mod+M', preferences:'Mod+Alt+Shift+B', search:'/', sort:'G+N'
  })
  assert.deepEqual(saved.modes, {notifications:'Release', sort:'Hold'})
  const portable = serializeShortcuts(saved)
  assert.doesNotMatch(portable, /meta|control|ctrl/i)
  assert.deepEqual(parseShortcuts(portable), saved)
})
