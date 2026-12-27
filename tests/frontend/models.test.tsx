import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse, type HttpResponseResolver } from 'msw'
import { useSyncExternalStore } from 'react'
import { expect, onTestFinished, test, vi } from 'vitest'
import { canUseAgent, repository } from '../../apps/web/src/core'
import { useModelSession } from '../../apps/web/src/modules/agent/modelMenu'
import { useKeyBindings } from '../../apps/web/src/shell/KeyBindings'
import SettingsPanels from '../../apps/web/src/shell/SettingsDialog'
import { useDensity } from '../../apps/web/src/shell/useDensity'
import { useTheme } from '../../apps/web/src/shell/useTheme'
import responses from '../fixtures/model-responses.json'
import { pendingRequest, server } from './server'

const models = '/api/agent/models'
const available = models + '/available'
const once = {once: true}

// Keep the shell's real subscription and access checks when changing actor.
function Settings({actor = 'admin'}: {actor?: string}) {
  useModelSession(actor)
  const state = useSyncExternalStore(repository.subscribe, repository.getSnapshot)
  const user = state.users.find(member => member.id === actor)!
  const shortcuts = useKeyBindings(actor, false, canUseAgent(state, actor))
  return <SettingsPanels initialPage="General" user={user} state={state} mobile={false}
    shortcuts={shortcuts} theme={useTheme()} density={useDensity(actor, false)} close={() => {}}/>
}

function configured() {
  return {
    ...structuredClone(responses.settings), revision: 2,
    providers: {openai: {enabled: true, models: ['gpt-5.4-nano'], roles: {}}},
  }
}

const adminSession = () => http.get(available, () => HttpResponse.json(structuredClone(responses.available)), once)
const initialSettings = () => HttpResponse.json(structuredClone(responses.settings))
const configuredSettings = () => HttpResponse.json(configured())
const button = (name: string) => screen.getByRole('button', {name})

async function openSettings(read: HttpResponseResolver = initialSettings) {
  server.use(adminSession(), http.get(models, read, once))
  onTestFinished(() => repository.setModelSession(null))
  const user = userEvent.setup()
  const view = render(<Settings/>)
  await user.click(button('Workspace model'))
  await screen.findByRole('button', {name: 'Skills'})
  return {user, view}
}

test('settings retry a malformed read and validate a restricted key before enabling allowances', async () => {
  const read = pendingRequest()
  const {user} = await openSettings(read.handle)
  await read.request
  expect(screen.getByRole('status').textContent).toContain('Loading settings')
  expect(screen.queryAllByRole('switch')).toHaveLength(0)
  read.respond(HttpResponse.json({...responses.settings, canManage: 'true'}))
  expect((await screen.findByRole('alert')).textContent).toContain('unavailable')
  expect(screen.queryAllByRole('switch')).toHaveLength(0)

  server.use(http.get(models, initialSettings, once))
  await user.click(button('Retry'))
  await user.click(await screen.findByRole('button', {name: 'OpenAI'}))
  expect(button('Allowances')).toHaveProperty('disabled', true)
  expect(screen.queryByRole('button', {name: 'Usage'})).toBeNull()
  const field = screen.getByLabelText('API key')
  expect(field).toHaveProperty('type', 'password')
  expect(button('Save')).toHaveProperty('disabled', true)
  await user.type(field, 'sk-admin-synthetic_for_tests_only{Enter}')
  expect(screen.getByRole('alert').textContent).toContain('Admin keys are not supported')
  expect(field).toBe(document.activeElement)
  expect(field).toHaveProperty('value', '')
  expect(field.getAttribute('aria-invalid')).toBe('true')

  const save = pendingRequest()
  server.use(http.post(models, save.handle, once), adminSession())
  const key = 'sk-proj-synthetic_for_tests_only'
  await user.type(field, key)
  await user.click(button('Show API key'))
  expect(field).toHaveProperty('type', 'text')
  await user.click(button('Save'))
  const request = await save.request
  expect(request.url).toBe(new URL(models, location.origin).href)
  expect(request.headers.get('Content-Type')).toBe('application/json')
  expect(await request.json()).toEqual({action: 'key', revision: 1, provider: 'openai', key})
  expect(field).toHaveProperty('value', '')
  expect(field).toHaveProperty('type', 'password')
  expect(field).toHaveProperty('disabled', true)
  expect(button('Save')).toHaveProperty('disabled', true)
  expect(screen.queryByRole('alert')).toBeNull()
  save.respond(HttpResponse.json(configured()))
  expect(await screen.findByLabelText('Replace API key')).toHaveProperty('value', '')
  expect(button('Allowances')).toHaveProperty('disabled', false)
  expect(button('Usage')).toHaveProperty('disabled', false)
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(key)
})

test('a rejected credential redirect never replays the key and invalidates access until the host reconfirms it', async () => {
  const {user} = await openSettings()
  await user.click(await screen.findByRole('button', {name: 'OpenAI'}))
  const save = pendingRequest()
  const refresh = pendingRequest()
  server.use(
    http.post(models, save.handle, once),
    http.get(available, refresh.handle, once),
  )
  const field = screen.getByLabelText('API key')
  await user.type(field, 'sk-proj-synthetic_for_tests_only{Enter}')
  await save.request
  save.respond(HttpResponse.redirect('https://workspace.test/redirect', 307))
  expect((await screen.findByRole('alert')).textContent).toContain('Could not confirm')
  await refresh.request
  expect(screen.queryByRole('button', {name: 'Skills'})).toBeNull()
  expect(field).toHaveProperty('value', '')
  expect(field).toHaveProperty('disabled', false)
  expect(button('Save')).toHaveProperty('disabled', true)
  expect(button('Allowances')).toHaveProperty('disabled', true)
  refresh.respond(HttpResponse.json(structuredClone(responses.available)))
  await screen.findByRole('button', {name: 'Skills'})
})

test('a newer session refresh cancels stale access and rejects a different actor or a network failure', async () => {
  const {user} = await openSettings()
  const stale = pendingRequest()
  const refresh = () => fireEvent(window, new Event('focus'))
  const noSkills = () => expect(screen.queryByRole('button', {name: 'Skills'})).toBeNull()
  server.use(http.get(available, stale.handle, once))
  refresh()
  const old = await stale.request
  expect(old.signal.aborted).toBe(false)
  server.use(http.get(available, () => HttpResponse.json({...responses.available, userId: 'other'}), once))
  refresh()
  await waitFor(noSkills)
  await waitFor(() => expect(old.signal.aborted).toBe(true))
  stale.respond(HttpResponse.json(structuredClone(responses.available)))
  await user.click(button('General'))
  noSkills()
  server.use(adminSession())
  refresh()
  await screen.findByRole('button', {name: 'Skills'})
  server.use(http.get(available, () => HttpResponse.error(), once))
  refresh()
  await waitFor(noSkills)
})

test('switching from admin to a member cancels a pending write and discards the editor', async () => {
  const save = pendingRequest()
  server.use(http.post(models, save.handle, once))
  const {user, view} = await openSettings(configuredSettings)
  const power = await screen.findByRole('switch', {name: 'AI features'})
  await user.click(power)
  const request = await save.request
  expect(await request.json()).toEqual({action: 'power', enabled: false, revision: 2})
  expect(power).toHaveProperty('disabled', true)
  expect(power).toHaveProperty('checked', true)
  const member = pendingRequest()
  server.use(http.get(available, member.handle, once))
  view.rerender(<Settings actor="ops"/>)
  await member.request
  expect(screen.queryByRole('button', {name: 'Skills'})).toBeNull()
  expect(screen.queryByRole('switch', {name: 'AI features'})).toBeNull()
  expect(screen.getByRole('region', {name: 'General'})).toBe(document.activeElement)
  await waitFor(() => expect(request.signal.aborted).toBe(true))
  save.respond(HttpResponse.json({...configured(), revision: 3, enabled: false}))
  member.respond(HttpResponse.json({...responses.available, userId: 'ops'}))
  await screen.findByRole('button', {name: 'Skills'})
  expect(screen.queryByRole('button', {name: 'Workspace model'})).toBeNull()
  expect(screen.queryByRole('button', {name: 'Usage'})).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a denied write clears settings and a usage-only retry cannot reopen management', async () => {
  // Only scroll overflow depends on layout. Exercise the actual usage tables.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  onTestFinished(() => { vi.unstubAllGlobals() })
  const {user} = await openSettings(configuredSettings)
  server.use(
    http.post(models, () => new HttpResponse(null, {status: 403}), once),
    http.get(available, () => new HttpResponse(null, {status: 403}), once),
  )
  await user.click(await screen.findByRole('switch', {name: 'AI features'}))
  expect((await screen.findByRole('alert')).textContent).toContain('Could not confirm')
  expect(screen.queryByRole('button', {name: 'Skills'})).toBeNull()
  expect(screen.queryAllByRole('switch')).toHaveLength(0)
  expect(screen.queryByRole('button', {name: 'OpenAI'})).toBeNull()
  expect(screen.queryByRole('button', {name: 'Usage'})).toBeNull()
  const usageOnly = {...configured(), canManage: false}
  server.use(http.get(models, () => HttpResponse.json(usageOnly)))
  await user.click(button('Retry'))
  await user.click(await screen.findByRole('button', {name: 'Usage'}))
  expect(screen.queryByRole('button', {name: 'Workspace model'})).toBeNull()
  expect(screen.queryByRole('table', {name: 'Usage by model'})).toBeNull()
  expect(screen.queryByText('No model usage this month.')).not.toBeNull()

  const usage = [
    {user: 'admin', model: 'gpt-5.4-nano', requests: 2, tokens: 6, usedNanoUsd: 25, reservedNanoUsd: 0},
    {user: 'worker', model: 'gpt-5.4-nano', requests: 1, tokens: 8, usedNanoUsd: 35, reservedNanoUsd: 5},
  ]
  server.use(http.get(models, () => HttpResponse.json({...usageOnly, usage}), once))
  await user.click(button('Refresh'))
  const table = await screen.findByRole('table', {name: 'Usage by model'})
  expect(within(table).getByRole('rowheader').textContent).toBe('GPT-5.4 nano')
  expect(within(table).getAllByRole('cell').map(cell => cell.textContent))
    .toEqual(['$0.00000006', '$0.000000005', '3', '14'])
  server.use(http.get(models, () => HttpResponse.json({...configured(), canReadUsage: false}), once))
  await user.click(button('Refresh'))
  await screen.findByRole('region', {name: 'General'})
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByRole('button', {name: 'Usage'})).toBeNull()
  expect(button('Workspace model')).toHaveProperty('disabled', false)
})

test('budget conflicts replace stale values and require explicit resubmission with the new revision', async () => {
  const {user} = await openSettings(configuredSettings)
  await user.click(await screen.findByRole('button', {name: 'Allowances'}))
  const cap = () => screen.getByRole('textbox', {name: 'Workspace cap (USD)'})
  expect(button('Save limits')).toHaveProperty('disabled', true)
  await user.clear(cap())
  await user.type(cap(), '19.1234567{Enter}')
  expect(screen.getByRole('alert').textContent).toContain('six decimal places')

  const save = pendingRequest()
  const newer = {...configured(), revision: 3, workspaceMicroUsd: 45_000_000}
  server.use(
    http.post(models, save.handle, once),
    http.get(models, () => HttpResponse.json(newer), once),
  )
  await user.clear(cap())
  await user.type(cap(), '19.123456{Enter}')
  const change = {action: 'budget', workspaceMicroUsd: 19_123_456, defaultMicroUsd: 15_000_000}
  expect(await (await save.request).json()).toEqual({...change, revision: 2})
  expect(cap()).toHaveProperty('disabled', true)
  expect(button('Save limits')).toHaveProperty('disabled', true)
  save.respond(new HttpResponse(null, {status: 409}))
  expect((await screen.findByRole('alert')).textContent).toContain('Settings changed')
  expect(cap()).toHaveProperty('value', '45.00')
  expect(button('Save limits')).toHaveProperty('disabled', true)

  const retry = pendingRequest()
  server.use(http.post(models, retry.handle, once), adminSession())
  await user.clear(cap())
  await user.type(cap(), '19.123456{Enter}')
  expect(await (await retry.request).json()).toEqual({...change, revision: 3})
  retry.respond(HttpResponse.json({...newer, revision: 4, workspaceMicroUsd: 19_123_456}))
  await waitFor(() => expect(cap()).toHaveProperty('disabled', false))
  expect(cap()).toHaveProperty('value', '19.123456')
  expect(button('Save limits')).toHaveProperty('disabled', true)
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a failed allowance edit keeps the draft in the dialog without changing the confirmed seat', async () => {
  const save = pendingRequest()
  const {user} = await openSettings(configuredSettings)
  server.use(
    http.post(models, save.handle, once),
    http.get(available, () => HttpResponse.error(), once),
  )
  await user.click(await screen.findByRole('button', {name: 'Allowances'}))
  const edit = button('Edit allowance for worker')
  await user.click(edit)
  const dialog = within(screen.getByRole('dialog', {name: 'worker'}))
  const extra = dialog.getByRole('textbox', {name: 'Top-up this month (USD)'})
  const pause = dialog.getByRole('switch', {name: 'Pause model access'})
  await user.clear(extra)
  await user.type(extra, '0.000001')
  await user.click(pause)
  await user.click(dialog.getByRole('button', {name: 'Save'}))
  expect(await (await save.request).json()).toEqual({
    action: 'seat', user: 'worker', revision: 2, period: responses.settings.period,
    allowanceMicroUsd: null, topUpMicroUsd: 1, paused: true,
  })
  const cancel = dialog.getByRole('button', {name: 'Cancel'})
  expect(cancel).toHaveProperty('disabled', true)
  expect(dialog.getByRole('button', {name: 'Save'})).toHaveProperty('disabled', true)
  save.respond(HttpResponse.error())
  expect((await dialog.findByRole('alert')).textContent).toContain('Could not confirm')
  expect(extra).toHaveProperty('value', '0.000001')
  expect(pause).toHaveProperty('checked', true)
  await user.click(cancel)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText('Paused')).toBeNull()
  await user.click(edit)
  expect(screen.getByRole('textbox', {name: 'Top-up this month (USD)'})).toHaveProperty('value', '0.00')
  expect(screen.getByRole('switch', {name: 'Pause model access'})).toHaveProperty('checked', false)
  expect(screen.queryByRole('alert')).toBeNull()
})
