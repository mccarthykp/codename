import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createServer } from 'vite'
import { selectProfile } from '../config/profiles.ts'

test('one release selection drives both web features and server tags', () => {
  assert.throws(() => selectProfile('mvpp'), /Unknown release profile/)
  assert.throws(() => selectProfile('full','agents'), /Unknown feature/)
  assert.deepEqual(selectProfile('full').tags, [])
  assert.deepEqual(selectProfile('mvp').tags, ['noagent'])
  const {features, tags} = selectProfile('mvp','people,relay')
  assert.equal(features.orgChart, false)
  assert.deepEqual(tags, ['noagent', 'norelay', 'nopeople', 'noorgchart'])
})

// Exercise the actual Vite definitions and aliases. A plain Node import of
// the domain package intentionally enables every feature.
const withoutBusinessViews = 'procurement,finance,people'
const cases = [
  {name:'full', profile:'full', agent:true, relay:true, business:true},
  {name:'MVP', profile:'mvp', agent:false, relay:true, business:true},
  {name:'without Relay', omit:'relay', agent:true, relay:false, business:true},
  {name:'Agent only', omit:'relay,' + withoutBusinessViews, agent:true, relay:false, business:false},
  {name:'Relay only', omit:'agent,' + withoutBusinessViews, agent:false, relay:true, business:false},
  {name:'shell only', omit:'agent,relay,' + withoutBusinessViews, agent:false, relay:false, business:false},
]

function fixture(createSeed) {
  const state = createSeed()
  state.workspaceModel = {
    enabled:true, revision:1, providers:{}, effortLevels:['medium'],
    defaultMicroUsd:0, workspaceMicroUsd:0, overrides:{},
  }
  state.skills.push({id:'original', userId:'admin', name:'Existing', instructions:'Keep this draft.'})
  state.notifications = ['chat', 'skills', 'order', 'review', 'financing', 'profile'].map(kind => ({
    id:kind, kind, message:kind, userId:'ops', senderId:'admin', read:false, createdAt:'2026-01-01T00:00:00Z',
  }))
  return JSON.stringify(state)
}

function installWindow(t, raw) {
  const localStorage = {getItem: key => key === 'forgeworks.procurement.v1' ? raw : null}
  const window = {localStorage, addEventListener() {}, matchMedia: () => ({matches:false, addEventListener() {}})}
  for (const [key, value] of Object.entries({window, localStorage})) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, {value, configurable:true})
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
  }
}

for (const {name, profile = 'full', omit = '', agent, relay, business} of cases) {
  test('release profile · ' + name, async t => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'codename-profile-'))
    // No .env files, real accounts, disk-backed browser storage or listening port.
    const original = process.env
    process.env = {...original, CODENAME_PROFILE:profile, CODENAME_OMIT:omit, VITE_RELAY_WORKSPACE:'', VITE_RELAY_HOSTED:'', VITE_WORKSPACE_MODELS:''}
    let server
    t.after(async () => {
      process.env = original
      try { await server?.close() } finally { await rm(cacheDir, {recursive:true, force:true}) }
    })
    server = await createServer({
      configFile:join(import.meta.dirname, '../vite.config.ts'), configLoader:'runner', envFile:false,
      cacheDir, server:{middlewareMode:true, hmr:false, watch:null}, optimizeDeps:{noDiscovery:true},
    })
    const load = path => server.ssrLoadModule('/src/' + path)
    const {createSeed} = await load('core/seed.ts')
    installWindow(t, fixture(createSeed))
    const {modules} = await load('shell/modules.ts')
    const routes = modules.map(item => item.path)
    assert.equal(routes.includes('agent'), agent, 'Agent navigation')
    assert.equal(routes.includes('relay'), relay, 'Relay navigation')
    for (const path of ['orders', 'finance', 'org-chart']) assert.equal(routes.includes(path), business, path)
    assert.ok(routes.includes('inbox'), 'the notification inbox is always available')

    const {createNotificationFeed} = await load('shell/Inbox.tsx')
    const notices = business ? ['order', 'review', 'financing', 'profile'] : ['profile']
    const chats = relay ? (agent ? ['chat', 'skills'] : ['chat']) : []
    for (const [channel, expected] of [['notifications', notices], ['messages', chats], ['all', [...chats, ...notices]]]) {
      const feed = createNotificationFeed('ops', channel)
      assert.deepEqual(feed.read().items.map(item => item.id), expected, channel + ' feed')
      assert.equal(feed.unreadCount(), expected.length, channel + ' unread count')
    }

    const {repository, applyCommand, canUseAgent} = await load('core/index.ts')
    const saved = repository.getSnapshot()
    assert.equal(canUseAgent(saved, 'admin'), agent, 'a stored model grant cannot enable an omitted module')
    const disableModel = () => applyCommand(saved, 'admin', {type:'setWorkspaceModel', configuration:null})
    const addSkill = () => applyCommand(saved, 'admin', {type:'saveSkill', name:'Example', instructions:'Test'})
    if (agent) {
      assert.equal(disableModel().workspaceModel, null)
      assert.equal(addSkill().skills.length, 2)
    } else {
      assert.throws(disableModel, /Unknown workspace command/)
      assert.throws(addSkill, /Unknown workspace command/)
    }
    if (!business) {
      assert.throws(() => applyCommand(saved, 'admin', {type:'prefer', supplierId:'nox', preferred:false}), /Procurement is unavailable/)
      assert.throws(() => applyCommand(saved, 'admin', {type:'financing'}), /Finance is unavailable/)
      assert.throws(() => applyCommand(saved, 'admin', {type:'placeOrgMember', userId:'ops', x:0, y:0}), /permission/)
    }
    const send = () => applyCommand(saved, 'admin', {type:'sendMessage', recipientId:'ops', message:'Test'})
    if (relay) assert.equal(send().notifications[0].message, 'Test')
    else assert.throws(send, /Relay is unavailable/)
    const read = applyCommand(saved, 'ops', {type:'read', notificationId:'profile'})
    assert.equal(read.notifications.find(n => n.id === 'profile').read, true)
    assert.equal(read.notifications.length, 6, 'hidden history survives account updates')
    assert.equal(read.skills[0].instructions, 'Keep this draft.')
    assert.equal(read.workspaceModel.enabled, true)

    const css = await server.transformRequest('/src/styles.css?direct')
    assert.equal(css.code.includes('.agent-thinking'), agent, 'Agent animation styles')
    assert.equal(css.code.includes('.model-options-grid'), agent, 'model settings styles')
    assert.equal(css.code.includes('--relay-list-width'), relay, 'Relay list styles')
    if (agent || relay) assert.ok(css.code.includes('.composer-send'), 'shared composer styles')
  })
}
