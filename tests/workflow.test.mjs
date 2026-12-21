import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowed, ariaShortcut, parseShortcuts, serializeShortcuts, shortcutLabel } from '../.test-build/shortcuts.js'
import { rankedReactions, conversations, indexRelay, searchRelay, elapsed, relayClock, relayChatClock, relayListClock, availableSkills, feedbackSkill, matchesSkillStart, searchSkills, applyCommand, can, canUseAgent, permissionSource, createRepository, createSeed, getFinance, materials, quotes, suppliers, workspaceUsers, workspaceRoles, rolePermissions } from '../.test-build/index.js'

const request = { type: 'request', quoteId: 'al-plate-nox', quantity: 1000, note: 'Base plates' }
const initial = createSeed()
const decide = (orderId, status) => ({ type: 'transition', orderId, status })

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

test('adding a Relay member carries one private chat into a separate group, preserving history and reads', () => {
  const post = {type:'sendMessage', recipientId:'finance', message:'Review', attachments:[crypto.randomUUID()]}
  let state = applyCommand(initial,'ops',post)
  const [root] = state.notifications
  state = applyCommand(state,'finance',{type:'toggleReaction',messageId:root.id,emoji:'👍'})
  state = applyCommand(state,'finance',{type:'sendMessage',recipientId:'ops',message:'Agreed',replyTo:root.id})
  const [reply] = state.notifications
  state = applyCommand(state,'ops',{type:'read',notificationId:reply.id})
  state = applyCommand(state,'admin',{type:'sendMessage',recipientId:'ops',message:'Separate'})
  const [privateRow] = state.notifications
  const groupId = 'group:' + crypto.randomUUID()
  const add = {type:'addChatMember',peer:'finance',memberId:'admin',groupId}
  const group = applyCommand(state,'ops',add)
  const [event,other,response,first] = group.notifications
  assert.equal(other,privateRow)
  assert.equal(event.userId,groupId)
  assert.equal(event.addedId,'admin')
  assert.deepEqual(event.readBy,['ops'])
  assert.deepEqual(response.readBy,['finance','ops','admin'])
  assert.deepEqual(first.readBy,['ops','admin'])
  for (const entry of [event, response, first]) {
    assert.equal(entry.groupId,groupId)
    assert.deepEqual(entry.participants,['ops','finance','admin'])
  }
  assert.equal(first.id,root.id)
  assert.equal(first.userId,root.userId)
  assert.deepEqual(first.attachments,root.attachments)
  assert.deepEqual(first.reactions,{'👍':['finance']})
  assert.equal(response.replyTo,root.id)
  assert.equal(state.notifications.at(-1).groupId,undefined)

  const send = {type:'sendMessage',recipientId:groupId,message:'Welcome',replyTo:root.id}
  const posted = applyCommand(group,'admin',send)
  const [message] = posted.notifications
  assert.equal(message.userId,groupId)
  assert.deepEqual(message.readBy,['admin'])
  const read = applyCommand(posted,'finance',{type:'readMany',notificationIds:[root.id,message.id,event.id]})
  assert.deepEqual(read.notifications[0].readBy,['admin','finance'])
  assert.deepEqual(read.notifications[1].readBy,['ops','finance'])
  assert.deepEqual(posted.notifications[0].readBy,['admin'])
  const reaction = applyCommand(read,'admin',{type:'toggleReaction',messageId:first.id,emoji:'👍'})
  assert.deepEqual(reaction.notifications.at(-1).reactions,{'👍':['finance','admin']})
  const edited = applyCommand(reaction,'admin',{type:'editMessage',messageId:message.id,message:'Changed'})
  assert.equal(edited.notifications[0].message,'Changed')
  const removed = applyCommand(edited,'admin',{type:'deleteMessage',messageId:message.id})
  assert.deepEqual(removed.notifications[0].readBy,event.participants)
  assert.equal(removed.notifications[0].groupId,groupId)
  assert.throws(() => applyCommand(read,'ops',{...send,replyTo:privateRow.id}))
  assert.throws(() => applyCommand(read,'ops',{...post,replyTo:root.id}))
  const direct = applyCommand(read,'ops',post)
  assert.equal(direct.notifications[0].groupId,undefined)
  assert.throws(() => applyCommand(direct,'ops',add))
  for (const command of [
    {...send, replyTo:event.id}, {type:'editMessage',messageId:event.id,message:'Changed'},
    {type:'deleteMessage',messageId:event.id}, {type:'toggleReaction',messageId:event.id,emoji:'👍'},
  ]) assert.throws(() => applyCommand(read,'ops',command))
})

test('Relay group membership is checked for each operation, including later additions and empty chats', () => {
  const state = applyCommand(initial,'admin',{type:'addUser',name:'Sam',email:'sam@shop.example',role:'operations',permissions:[]})
  const memberId = state.users.at(-1).id
  const groupId = 'group:' + crypto.randomUUID()
  const add = {type:'addChatMember',peer:'finance',memberId:'admin',groupId}
  for (const change of [{peer:'ops'},{peer:'absent'},{memberId:'ops'},{memberId:'finance'},{memberId:'absent'},{groupId:'fake'}]) {
    assert.throws(() => applyCommand(state,'ops',{...add,...change}))
  }
  const group = applyCommand(state,'ops',add)
  assert.equal(group.notifications.length,1)
  const send = {type:'sendMessage',recipientId:groupId,message:'Team only'}
  const posted = applyCommand(group,'finance',send)
  const messageId = posted.notifications[0].id
  const invite = {...add,peer:groupId,memberId}
  for (const command of [send, {...invite,memberId:'ops'}, {type:'readMany',notificationIds:[messageId]},
    {type:'toggleReaction',messageId,emoji:'👍'}, {type:'editMessage',messageId,message:'Different'},
    {type:'deleteMessage',messageId}]) assert.throws(() => applyCommand(posted,memberId,command))
  const joined = applyCommand(posted,'admin',invite)
  assert.equal(joined.notifications[0].addedId,memberId)
  assert.deepEqual(joined.notifications[1].readBy,['finance',memberId])
  assert.deepEqual(joined.notifications[1].participants,['ops','finance','admin',memberId])
  assert.throws(() => applyCommand(joined,'admin',invite))
  const reply = applyCommand(joined,memberId,{...send,replyTo:messageId})
  assert.equal(reply.notifications[0].senderId,memberId)
  const revoked = applyCommand(reply,'admin',{type:'removeUser',userId:memberId})
  assert.throws(() => applyCommand(revoked,memberId,send))
  assert.throws(() => applyCommand(revoked,'ops',invite))
  assert.throws(() => applyCommand(revoked,'ops',send), /archived/)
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

test('Relay groups visible mail addresses, chats and skill notices without crossing profiles', () => {
  const state = structuredClone(initial)
  state.users.find(user => user.id === 'admin').email = 'kevin@shop.example'
  const received = [{id:'chat', kind:'chat', senderId:'admin', userId:'ops', read:false, message:'Check this',
    createdAt:'2026-01-01T00:00:00Z'}]
  const mail = {userId:'ops', email:'alex@shop.example', items:[
    {id:'one', from:'supplier@example.org', recipients:['Alex@shop.example','Kevin@shop.example','kevin@shop.example'],
      subject:'Quote', createdAt:'2026-01-02T00:00:00Z'},
    {id:'two', from:'alex@shop.example', recipients:['SUPPLIER@example.org'], subject:'Re: Quote',
      createdAt:'2026-01-03T00:00:00Z'},
  ]}
  const rows = conversations(state, 'ops', received, [], mail)
  assert.equal(rows.size, 3)
  assert.deepEqual(rows.get('admin').messages.map(entry => entry.message), ['Check this','Quote'])
  assert.deepEqual(rows.get('admin').unread, ['chat'])
  assert.deepEqual(rows.get('mailto:supplier@example.org').messages.map(entry => entry.own), [false,true])
  assert.equal(rows.has('mailto:alex@shop.example'), false)
  const other = conversations(state, 'finance', received, [], mail)
  assert.equal(other.size, 2)
  assert.equal([...other.values()].flatMap(row => row.messages).length, 0)
})

test('Relay ranks users, addresses, subjects, chat and visible email bodies by relevance', () => {
  const state = createSeed()
  const mail = {userId:'ops', email:'alex@shop.example', items:[
    {id:'first', from:'accounts@a.example', recipients:null, subject:'Quote', body:'Laser cut tooling ready', createdAt:'2026-12-01T10:10:00Z'},
    {id:'second', from:'tooling@shop.example', recipients:['alex@shop.example'], subject:'New job', createdAt:'2026-12-01T10:11:00Z'},
    {id:'third', from:'bob@shop.example', recipients:['alex@shop.example'], subject:'Tooling', createdAt:'2026-12-01T10:20:00Z'},
  ]}
  const rows = Array.from(conversations(state, 'ops', [], [], mail).values())
  const index = indexRelay(rows)
  const matches = searchRelay(index, 'TOOLING')
  assert.deepEqual(matches.map(hit => hit.row.address), ['tooling@shop.example', 'bob@shop.example', 'accounts@a.example'])
  assert.equal(matches[2].snippet,'Laser cut tooling ready')
  assert.equal(searchRelay(index, 'kvn mc')[0].row.contact.id, 'admin')
  assert.equal(searchRelay(index, 'cut ready')[0].row.address, 'accounts@a.example')
  assert.equal(searchRelay(indexRelay(Array.from(conversations(state, 'finance', [], [], mail).values())), 'tooling').length,0)
})

test('saved roles and grants drop the retired email restriction', () => {
  const port = sharedStorage()
  const legacy = createSeed()
  legacy.grants.admin.push('externalEmail')
  legacy.defaultRoles[0].permissions.push('externalEmail')
  port.write(JSON.stringify(legacy))
  const restored = createRepository(port).getSnapshot()
  assert.deepEqual(restored.grants.admin, initial.grants.admin)
  assert.deepEqual(restored.defaultRoles, initial.defaultRoles)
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

test('only permanent admins can save and remove the shared model configuration', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const other = createRepository(port)
  const save = (configuration, user = 'admin') => repo.execute(user, {type: 'setWorkspaceModel', configuration})
  const local = {provider:'local', models:['qwen3:8b'], endpoint:'http://localhost:1234/v1'}
  assert.equal(repo.getSnapshot().workspaceModel, null)
  await assert.rejects(save(local, 'ops'), /Workspace admins/)
  await repo.execute('admin', {type:'delegate', userId:'ops', permissions:['admin', 'workspaceModel'], minutes:10})
  assert.equal(can(repo.getSnapshot(), 'ops', 'workspaceModel'), true)
  await assert.rejects(save(local, 'ops'), /Workspace admins/)
  await save({...local, apiKey:'discard-me'})
  port.flush()
  assert.deepEqual(other.getSnapshot().workspaceModel, local)
  for (const endpoint of ['', 'localhost', 'file:///test', 'https://name:pass@example.org', 'http://host?key=test', 'http://host/#key']) {
    await assert.rejects(save({...local, endpoint}), /server URL/)
  }
  for (const invalid of [undefined, {}, {provider:'other', models:['x']},
    ...[[], [' '], ['sk-example'], ['qwen3:8b','qwen3:8b'], ['gpt-5.4']].map(models => ({...local, models}))]) {
    await assert.rejects(save(invalid))
  }
  assert.deepEqual(repo.getSnapshot().workspaceModel, local)
  for (const provider of ['openai', 'anthropic']) {
    const models = provider === 'openai' ? ['gpt-5.4', 'gpt-5.4-mini'] : ['claude-sonnet-4-6']
    await assert.rejects(save({provider, models}), /connect/)
    for (const method of ['demo-sign-in', 'demo-api-key']) {
      await save({...local, provider, models, method, apiKey:'discard-me', token:'discard-me'})
      assert.deepEqual(createRepository(port).getSnapshot().workspaceModel, {provider, models, method})
      assert.ok(!port.read().includes('discard-me'))
    }
  }
  await assert.rejects(save({...local, method:'demo-sign-in'}), /connection method/)
  await assert.rejects(save(null, 'ops'), /Workspace admins/)
  await save(null)
  assert.equal(createRepository(port).getSnapshot().workspaceModel, null)
  assert.deepEqual(repo.getSnapshot().grants, initial.grants)
})

test('model permissions are independent, role bounded and expire with a delegation', () => {
  const start = Date.parse('2026-12-01T10:00:00Z')
  const run = (state, command) => applyCommand(state, 'admin', command, new Date(start).toISOString())
  const access = (state, userId, now = start) =>
    ['codenameModel', 'workspaceModel'].map(item => permissionSource(state, userId, item, now))
  assert.deepEqual(access(initial, 'admin'), ['saved', 'saved'])
  assert.deepEqual(access(initial, 'ops'), ['saved', undefined])
  const added = run(initial, {type:'addRole', name:'Builder', permissions:['workspaceModel']})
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
  const assign = permissions => run(initial, {type:'permissions', userId:'ops', permissions})
  assert.equal(can(initial,'admin',draft),true)
  for (const actor of ['ops','finance']) assert.equal(can(initial,actor,draft),false)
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
  const delegated = run(initial,{type:'delegate',userId:'finance',permissions:['admin',draft],minutes:1})
  assert.equal(permissionSource(delegated,'finance',draft,now),'delegated')
  assert.equal(can(delegated,'finance',draft,now+60000),false)
  assert.equal(can(delegated,'finance','workspaceModel',now),false)
  const manager = run(initial,{type:'delegate',userId:'finance',permissions:['admin'],minutes:1})
  assert.equal(can(manager,'finance',draft,now),false)
})

test('restoring a workspace adds drafting only to permanent admins and preserves custom role restrictions', () => {
  const port = sharedStorage()
  const legacy = createSeed()
  const draft = 'agent.modules.draft'
  legacy.grants.admin = legacy.grants.admin.filter(item => item !== draft)
  legacy.grants.finance.push('workspaceModel')
  for (const role of legacy.defaultRoles) role.permissions = role.permissions.filter(item => item !== draft)
  port.write(JSON.stringify(legacy))
  const state = createRepository(port).getSnapshot()
  assert.deepEqual(state.defaultRoles,legacy.defaultRoles)
  assert.equal(can(state,'finance','workspaceModel'),true)
  assert.equal(can(state,'finance',draft),false)
  assert.equal(can(state,'admin',draft),true)
})

test('older provider selections remain readable without inventing an authorization', () => {
  const port = sharedStorage()
  const workspaceModel = {provider:'openai', model:'example'}
  port.write(JSON.stringify({...createSeed(), workspaceModel:{...workspaceModel, token:'discard-me'}}))
  assert.deepEqual(createRepository(port).getSnapshot().workspaceModel, {provider:'openai', models:['example']})
})

test('model choices are personal, limited to enabled IDs and reset when those IDs disappear', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const set = models => repo.execute('admin', {type:'setWorkspaceModel', configuration:models
    ? {provider:'openai', models, method:'demo-api-key'} : null})
  const choose = (user, model, provider = 'openai') => repo.execute(user, {type:'chooseAgentModel', provider, model})
  const models = ['gpt-5.4', 'gpt-5.4-mini']
  await assert.rejects(choose('admin', models[0]), /enabled/)
  await set(models)
  await assert.rejects(choose('ops', models[0]), /permission/)
  await assert.rejects(choose('admin', models[0], 'local'), /enabled/)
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
    provider, models:[model], method:'demo-sign-in', effortLevels,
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
  await repo.execute('admin', {type:'setWorkspaceModel', configuration:{
    provider:'openai', models:[workspace.model], method:'demo-api-key',
  }})
  await repo.execute('admin', workspace)
  await repo.execute('admin', codename)
  assert.equal(createRepository(port).getSnapshot().agentModelChoices.admin, undefined)
  await assert.rejects(repo.execute('ops', workspace), /permission/)
  await repo.execute('admin', {type:'permissions', userId:'ops', permissions:['workspaceModel']})
  await repo.execute('ops', workspace)
  await assert.rejects(repo.execute('ops', codename), /permission/)
  assert.equal(repo.getSnapshot().agentModelChoices.ops, workspace.model)
  const legacy = {...repo.getSnapshot(), workspaceModel:{provider:'openai', models:[workspace.model]}}
  assert.throws(() => applyCommand(legacy, 'admin', workspace), /enabled/)
})

test('slash search combines default and shared skills with only the current user’s personal skills', () => {
  const personal = [
    {userId:'ops', id:'a', name:'Purchase orders'},
    {userId:'ops', id:'b', name:'Open purchase orders'},
    {userId:'ops', id:'c', name:'Résumé'},
    {userId:'finance', id:'d', name:'Payroll'},
  ]
  const workspace = [{id:'team', name:'Shift handoff', description:'Prepare a shift handoff.'}]
  const skills = availableSkills(personal, 'ops', workspace)
  const ids = (query, recent) => searchSkills(skills, query, recent).map(item => item.id)
  const feedback = feedbackSkill
  assert.equal(feedback.description, 'Share feedback with the codename team.')
  assert.deepEqual(availableSkills([], 'admin'), [feedback])
  assert.deepEqual(availableSkills([], 'ops', [{id:'feedback', name:'Override', description:'Replace'}]), [feedback])
  assert.deepEqual(availableSkills(personal, 'finance').map(item => item.id), ['d', feedback.id])
  assert.deepEqual(ids('').slice(-2), [feedback.id, 'workspace:team'])
  assert.deepEqual(ids('handoff'), ['workspace:team'])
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
  const state = createSeed()
  state.workspaceSkills = [{id:'shift', name:'Shift status', description:'Summarize this shift.'}]
  for (const actor of ['ops', 'finance', 'admin']) {
    for (const id of [feedbackSkill.id, 'shift', 'workspace:shift']) {
      assert.throws(() => applyCommand(state, actor, {type:'saveSkill', id, name:'Rewrite', instructions:'Change'}), /no longer available/)
      assert.throws(() => applyCommand(state, actor, {type:'deleteSkill', id}), /no longer available/)
    }
  }
  const personal = [{userId:'admin', id:'mine', name:'Feedback', instructions:'Private'}]
  const choices = availableSkills(personal, 'admin', state.workspaceSkills)
  assert.deepEqual(searchSkills(choices, 'feedback', ['mine']).map(item => item.id), [feedbackSkill.id, 'mine'])
})

test('skills belong to one profile, require current Agent access and survive a reload', async () => {
  const port = sharedStorage()
  const legacy = createSeed()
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

test('Relay list times switch at local day and week boundaries across a year change', () => {
  const time = relayListClock(new Date(2026, 0, 1, 9, 30).getTime())
  const midnight = new Date(2026, 0, 1)
  assert.equal(time(midnight), midnight.toLocaleTimeString(undefined, {hour:'numeric',minute:'2-digit'}))
  for (const day of [new Date(2025, 11, 31, 23, 59), new Date(2025, 11, 28)]) {
    assert.equal(time(day), day.toLocaleDateString(undefined, {weekday:'short'}))
  }
  assert.equal(time(new Date(2025, 11, 27, 23, 59)), '12/27/25')
  assert.equal(time(new Date(2025, 0, 2)), '1/2/25')
})

test('Chat shows the time independently of its local calendar hover label', () => {
  const chat = relayChatClock(new Date(2026,0,1,15).getTime())
  const stamp = new Date(2025,11,31,23,15)
  assert.deepEqual(chat(stamp.getTime()),{date:'Yesterday',clock:stamp.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})})
  assert.equal(chat(new Date(2026,0,1,0,1).getTime()).date,'Today')
  const tuesday = new Date(2025,11,30,9)
  assert.equal(chat(tuesday.getTime()).date,tuesday.toLocaleDateString(undefined,{weekday:'long'}))
  assert.equal(chat(new Date(2025,11,27).getTime()).date,'12/27/25')
  const sunday = relayChatClock(new Date(2026,0,4,13).getTime())
  assert.equal(sunday(new Date(2026,0,3,20).getTime()).date,'Yesterday')
})

test('Relay labels use the local 15-minute cutoff, yesterday and calendar year boundaries', () => {
  const now = new Date(2026, 11, 18, 12, 0).getTime()
  const at = relayClock(now)
  const time = ms => new Date(ms).toLocaleTimeString(undefined, {hour:'numeric', minute:'2-digit'})
  const recent = now - 15 * 60000
  assert.equal(at(new Date(recent + 1).toISOString()), time(recent + 1))
  assert.equal(at(new Date(recent).toISOString()), 'Today at ' + time(recent))
  const yesterday = new Date(2026, 11, 17, 0, 1)
  assert.equal(at(yesterday.toISOString()), 'Yesterday at ' + time(yesterday))
  for (const d of [new Date(2026, 11, 16, 23), new Date(now - 48 * 3600000), new Date(2026, 10, 2)]) {
    assert.equal(at(d.toISOString()), d.toLocaleDateString(undefined, {month:'short',day:'numeric'}) + ' at ' + time(d))
  }
  const prev = new Date(2025, 11, 31, 23, 58)
  assert.equal(at(prev.toISOString()), prev.toLocaleDateString(undefined, {month:'short',day:'numeric',year:'numeric'}))
  const jan = relayClock(new Date(2026, 0, 1, 0, 3).getTime())
  assert.equal(jan(prev.toISOString()), 'Yesterday at ' + time(prev))
  assert.equal(at(new Date(now).toISOString(),true), 'Today')
  assert.equal(at(yesterday.toISOString(),true), 'Yesterday')
  assert.equal(jan(prev.toISOString(),true), 'Yesterday')
  assert.equal(at(prev.toISOString(),true),prev.toLocaleDateString(undefined,{month:'short', day:'numeric', year:'numeric'}))
  const older = new Date(2026, 11, 12, 9)
  assert.equal(at(older.toISOString(),true),older.toLocaleDateString(undefined,{month:'short',day:'numeric'}))
  assert.equal(at('invalid'), '')
})

test('skill creation and chat activity use minutes, hours, weeks and complete calendar months and years', () => {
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
  await repo.execute('ops', {...create, id:original.id, instructions:'New private copy'})
  await repo.execute('admin', {type:'delegate', userId:'finance', minutes:10, permissions:['admin']})
  const review = {type:'reviewSkill', id:candidate.id, revision:0, name:'Skillio',
    instructions:"Print 'Hello World!'", enabled:true, publish:false}
  const decline = {type:'declineSkill', id:candidate.id, revision:0}
  await assert.rejects(repo.execute('finance', review), /administrator/)
  await assert.rejects(repo.execute('finance', decline), /administrator/)
  assert.equal(repo.getSnapshot().skillCandidates[0].instructions, 'Original')
  const send = {type:'sendSkillio', chatId:'admin-chat', model:'', parts:[{skillId:'workspace:' + candidate.id}]}
  await assert.rejects(repo.execute('admin', send), /Skillio/)
  await repo.execute('admin', {...review, enabled:false})
  await assert.rejects(repo.execute('admin', send), /Skillio/)
  await assert.rejects(repo.execute('admin', review), /changed/)
  await repo.execute('admin', {...review, revision:1})
  await repo.execute('admin', send)
  await assert.rejects(repo.execute('finance', {...send, chatId:'other'}), /Skillio/)
  await assert.rejects(repo.execute('admin', {...review, revision:2, publish:true, name:'Feedback'}), /already/)
  await assert.rejects(repo.execute('admin', decline), /changed/)
  assert.equal(repo.getSnapshot().notifications.filter(n => n.userId === 'ops' && n.kind === 'skills').length, 0)
  await repo.execute('admin', {...review, revision:2, publish:true})
  const published = createRepository(port).getSnapshot()
  const decisions = published.notifications.filter(n => n.userId === 'ops' && n.kind === 'skills')
  assert.equal(decisions.length, 1)
  assert.equal(decisions[0].read, false)
  assert.equal(decisions[0].senderId, 'admin')
  assert.match(decisions[0].message, /Promoted.*Hello.*Skillio/)
  await assert.rejects(repo.execute('admin', {...decline, revision:2}), /changed/)
  assert.equal(published.skills[0].instructions, 'New private copy')
  assert.equal(published.skillCandidates.length, 0)
  assert.equal(published.workspaceSkills[0].name, 'Skillio')
  await repo.execute('finance', {...send, chatId:'other'})
  await assert.rejects(repo.execute('ops', suggest), /already/)
  await repo.execute('ops', {type:'deleteSkill', id:original.id})
  assert.equal(repo.getSnapshot().workspaceSkills.length, 1)
})

test('declining a candidate notifies the requester, keeps the original and allows resubmission', () => {
  let state = applyCommand(createSeed(), 'ops', {type:'saveSkill', name:'Check', instructions:'Review'})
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
  assert.match(decision.message, /Declined.*Check/)
  assert.deepEqual(result.skills, state.skills)
  assert.deepEqual(result.skillCandidates, [])
  const retry = applyCommand(result, 'ops', suggest)
  const [resubmitted] = retry.skillCandidates
  assert.equal(retry.skillCandidates.length, 1)
  assert.notEqual(resubmitted.id, candidate.id)
  assert.equal(resubmitted.name, candidate.name)
  assert.equal(resubmitted.instructions, candidate.instructions)
  assert.equal(resubmitted.sourceId, candidate.sourceId)
  assert.deepEqual(resubmitted.enabledFor, [])
  assert.equal(retry.notifications[0].senderId, 'ops')
  assert.equal(retry.notifications[0].userId, 'admin')
  assert.equal(retry.notifications[0].read, false)
  assert.notEqual(retry.notifications[0].id, state.notifications[0].id)
  assert.throws(() => applyCommand(retry, 'ops', suggest), /already/)
})

test('permanent admins publish directly or create workspace skills without reviews or notices', () => {
  const create = {type:'createWorkspaceSkill', name:'Handoff', instructions:'Summarize open orders'}
  let state = applyCommand(createSeed(), 'admin', {...create, type:'saveSkill'})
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
  assert.equal(state.skills.length, 1)
  assert.deepEqual(state.skillCandidates ?? [], [])
  assert.deepEqual(state.notifications, [])
  state = applyCommand(state, 'admin', {type:'delegate', userId:'ops', minutes:10, permissions:['admin']})
  assert.throws(() => applyCommand(state, 'ops', {...create, name:'Restricted'}), /administrator/)
})

test('Skillio sends only a real, personal skill tag with matching instructions on each turn', async () => {
  const port = sharedStorage()
  const repo = createRepository(port)
  const skill = {type:'saveSkill', name:'Skillio', instructions:"Print 'Hello World!'"}
  const send = {type:'sendSkillio', chatId:'demo', model:'', parts:[{skillId:'workspace:feedback'}]}
  await repo.execute('ops', skill)
  const {id} = repo.getSnapshot().skills[0]
  await assert.rejects(repo.execute('ops', send), /Skillio/)
  await assert.rejects(repo.execute('ops', {...send, parts:['/Skillio']}), /Skillio/)
  const message = {...send, parts:['Use ', {skillId:id}, ' now']}
  await assert.rejects(repo.execute('finance', message), /Skillio/)
  await repo.execute('ops', {...skill, id, instructions:'Print something else'})
  await assert.rejects(repo.execute('ops', message), /Skillio/)
  await repo.execute('ops', {...skill, id, name:'Other'})
  await assert.rejects(repo.execute('ops', message), /Skillio/)
  await repo.execute('ops', {...skill, id})
  await repo.execute('ops', message)
  const [chat] = createRepository(port).getSnapshot().agentChats
  assert.equal(chat.userId, 'ops')
  assert.equal(chat.permission, 'codenameModel')
  assert.equal(chat.title, 'Use Skillio now')
  assert.equal(chat.messages[0].text, 'Use Skillio now')
  assert.deepEqual(chat.messages[0].skills, [{offset:4,name:'Skillio'}])
  assert.equal(chat.messages[1].text, 'Hello World!')
  assert.equal(chat.messages[0].sentAt, chat.messages[1].sentAt)
  assert.ok(!JSON.stringify(chat).includes(skill.instructions))
  await assert.rejects(repo.execute('ops', {...send, parts:['Again']}), /Skillio/)
  await repo.execute('ops', message)
  await repo.execute('finance', skill)
  const other = repo.getSnapshot().skills[1]
  await assert.rejects(repo.execute('finance', {...send, parts:[{skillId:other.id}]}), /chat/)
  await repo.execute('ops', {type:'deleteSkill', id})
  await assert.rejects(repo.execute('ops', message), /Skillio/)
  assert.equal(repo.getSnapshot().agentChats.length, 1)
  assert.equal(repo.getSnapshot().agentChats[0].messages.length, 4)
  await repo.execute('admin', {type:'removeUser', userId:'ops'})
  assert.deepEqual(repo.getSnapshot().agentChats, [])
})

test('the demo checks live model access and delegation expiry before writing chat history', () => {
  const state = createSeed()
  state.skills = [{id:'s',userId:'ops',name:'Skillio',instructions:"Print 'Hello World!'"}]
  const send = {type:'sendSkillio', chatId:'demo', model:'', parts:[{skillId:'s'}]}
  state.grants.ops = ['workspaceModel']
  assert.throws(() => applyCommand(state, 'ops', send), /permission/)
  const workspace = {...send, model:'gpt-5.4'}
  assert.throws(() => applyCommand(state, 'ops', workspace), /enabled/)
  state.workspaceModel = {provider:'openai',method:'demo-sign-in',models:[workspace.model]}
  assert.equal(applyCommand(state, 'ops', workspace).agentChats[0].permission, 'workspaceModel')
  state.grants.ops = []
  assert.throws(() => applyCommand(state, 'ops', workspace), /permission/)
  const temp = applyCommand(state, 'admin', {type:'delegate', userId:'ops', permissions:['codenameModel'], minutes:1})
  assert.equal(applyCommand(temp, 'ops', send).agentChats.length, 1)
  assert.throws(() => applyCommand(temp, 'ops', send, new Date(temp.delegation.expiresAt).toISOString()), /permission/)
})

test('legacy snapshots preserve demo Agent access without enabling workspace builders', async () => {
  const port = sharedStorage()
  const legacy = createSeed()
  delete legacy.workspaceModel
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
    assert.equal(can(state, id, 'codenameModel'), true)
    assert.equal(can(state, id, 'workspaceModel'), id === 'admin')
  }
  await repo.execute('admin', {type:'permissions', userId:'ops', permissions:[]})
  assert.equal(can(createRepository(port).getSnapshot(), 'ops', 'codenameModel'), false)
})

test('profile changes are scoped to the actor, validated and cleared on removal', () => {
  const photo = 'data:image/jpeg;base64,/9j/4AAQ'
  const command = {type: 'updateProfile', phone: ' +1 (555) 555-0110 ', photo}
  const next = applyCommand(initial, 'ops', command)
  const ops = state => state.users.find(user => user.id === 'ops')
  assert.equal(ops(next).phone, command.phone.trim())
  assert.equal(ops(next).photo, photo)
  assert.equal(ops(initial).phone, undefined)
  assert.deepEqual(next.users.slice(1), initial.users.slice(1))
  assert.deepEqual(next.grants, initial.grants)
  assert.throws(() => applyCommand(initial, 'missing', command))
  for (const phone of ['abc', '12', '0'.repeat(16)]) {
    assert.throws(() => applyCommand(next, 'ops', {...command, phone}), /phone/)
  }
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
  clean.skills = [{id:'test', userId:'ops', name:'Skillio', instructions:"Print 'Hello World!'"}]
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
  await first.execute('ops', {type:'sendSkillio', chatId:'new', model:'', parts:[{skillId:'test'}]})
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
