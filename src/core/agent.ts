import { can } from './access.js'
import { effortLevels, modelProviders, type DemoState, type EffortLevel, type ModelProvider, type ProviderConfig, type SeatLimit, type User, type WorkspaceModel } from './types.js'

export const providers = Object.keys(modelProviders) as ModelProvider[]
export const modelCatalog = {
  openai: [
    {id:'gpt-5.4', label:'GPT-5.4'},
    {id:'gpt-5.4-mini', label:'GPT-5.4 mini'},
    {id:'gpt-5.4-nano', label:'GPT-5.4 nano'},
  ],
  anthropic: [
    {id:'claude-opus-4-6', label:'Claude Opus 4.6'},
    {id:'claude-sonnet-4-6', label:'Claude Sonnet 4.6'},
    {id:'claude-haiku-4-5', label:'Claude Haiku 4.5'},
  ],
}
export const effortLabels: Record<EffortLevel, string> = {low:'Low', medium:'Medium', high:'High'}
export type ModelMenu = {models:string[]; effortLevels:EffortLevel[]}
const models = new Map(providers.flatMap(provider =>
  modelCatalog[provider].map(({id,label}) => [id, {provider, label}] as const)))
export const modelProvider = (id:string) => models.get(id)?.provider
export const modelLabel = (id:string) => models.get(id)?.label ?? id
export const monthUTC = () => new Date().toISOString().slice(0,7)
export const defaultModelSettings = ():WorkspaceModel => ({
  revision:0, enabled:false, providers:{}, effortLevels:[...effortLevels],
  defaultMicroUsd:15_000_000, workspaceMicroUsd:0, overrides:{},
})

export function availableModels(config:WorkspaceModel | null, user?:User):ModelMenu | null {
  if (!user || !config?.enabled || config.overrides[user.id]?.paused) return null
  const models = providers.flatMap(provider => {
    const p = config.providers[provider]
    if (!p?.enabled) return []
    return p.models.filter(id => !p.roles[id] || p.roles[id].includes(user.role))
  })
  return models.length ? {models, effortLevels:config.effortLevels} : null
}

// Revalidate saved choices on restore and when an admin changes access or models.
// A later re-grant must not silently restore a revoked model or effort level.
export function pruneModelChoices(state: DemoState, now = Date.now()) {
  const {agentModelChoices: choices, agentEffortChoices: efforts} = state
  for (const id of new Set([...Object.keys(choices), ...Object.keys(efforts)])) {
    const menu = can(state, id, 'workspaceModel', now)
      ? availableModels(state.workspaceModel, state.users.find(user => user.id === id)) : null
    const choice = choices[id], effort = efforts[id]
    if (!choice || !menu?.models.includes(choice)) delete choices[id]
    if (!effort || !menu?.effortLevels.includes(effort)) delete efforts[id]
  }
}

export function seatLimit(config:WorkspaceModel, id:string, month:string):SeatLimit {
  const seat = config.overrides[id]
  return {allowanceMicroUsd:seat?.allowanceMicroUsd ?? null, paused:!!seat?.paused,
    topUpMicroUsd:seat?.period === month ? seat.topUpMicroUsd : 0}
}

// Parse decimal digits directly. Never round a user's limit through binary floats.
export function parseUSD(value:string) {
  const match = /^(\d{1,7})(?:\.(\d{1,6}))?$/.exec(value.trim())
  if (!match) throw new Error('Enter a dollar amount with up to six decimal places.')
  return amount(Number(match[1] + (match[2] ?? '').padEnd(6,'0')))
}
function amount(value:number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000_000) throw new Error('Enter an amount from $0 to $1,000,000.')
  return value
}

function providerConfig(provider:ModelProvider, p:ProviderConfig):ProviderConfig {
  const options = modelCatalog[provider]
  if (typeof p.enabled !== 'boolean' || !Array.isArray(p.models) || new Set(p.models).size !== p.models.length ||
    p.models.some(id => modelProvider(id) !== provider)) throw new Error('Choose models available from this provider.')
  const roles:ProviderConfig['roles'] = {}
  for (const {id} of options) {
    const list = p.roles?.[id]
    if (list === undefined) continue
    if (!Array.isArray(list) || list.some(role => !/^(operations|admin|finance|custom-[\w-]+)$/.test(role))) {
      throw new Error('Choose valid workspace roles.')
    }
    roles[id] = [...new Set(list)]
  }
  return {enabled:p.enabled, models:options.map(m => m.id).filter(id => p.models.includes(id)), roles}
}

// Demo snapshots hold only allowlisted, non-secret settings. Older sample-key
// selections migrate without giving any other connection a credential.
type LegacyModel = {method:string; provider:ModelProvider; models:string[]; effortLevels?:EffortLevel[]}

export function normalizeWorkspaceModel(input:WorkspaceModel | LegacyModel):WorkspaceModel {
  const next = defaultModelSettings()
  if (!input || typeof input !== 'object') throw new Error('Invalid model settings.')
  if (!('providers' in input)) {
    if (input.method !== 'demo-api-key' || !providers.includes(input.provider)) throw new Error('An API key is required.')
    // A saved sample key predates the workspace switch and cannot opt users in.
    input = {...next, effortLevels:input.effortLevels ?? next.effortLevels,
      providers:{[input.provider]:{enabled:true,models:input.models,roles:{}}}}
  }
  if (!Number.isSafeInteger(input.revision) || input.revision < 0 || typeof input.enabled !== 'boolean' ||
    !input.providers || Array.isArray(input.providers) || typeof input.providers !== 'object' ||
    Object.keys(input.providers).some(p => !Object.hasOwn(modelProviders,p))) throw new Error('Invalid model settings.')
  next.revision = input.revision
  next.enabled = input.enabled
  next.defaultMicroUsd = amount(input.defaultMicroUsd)
  next.workspaceMicroUsd = amount(input.workspaceMicroUsd)
  for (const id of providers) {
    const provider = input.providers[id]
    if (provider) next.providers[id] = providerConfig(id,provider)
  }
  const levels = input.effortLevels
  if (!Array.isArray(levels) || !levels.length || levels.some(e => !effortLevels.includes(e)) || new Set(levels).size !== levels.length) {
    throw new Error('Choose one or more available effort levels without duplicates.')
  }
  next.effortLevels = effortLevels.filter(e => levels.includes(e))
  for (const [id, seat] of Object.entries(input.overrides ?? {})) {
    if (!/^(ops|finance|admin|[\da-f-]{36})$/.test(id) || !/^\d{4}-\d{2}$/.test(seat.period)) throw new Error('Invalid seat.')
    next.overrides[id] = {paused:seat.paused === true, period:seat.period, topUpMicroUsd:amount(seat.topUpMicroUsd),
      allowanceMicroUsd:seat.allowanceMicroUsd === null ? null : amount(seat.allowanceMicroUsd)}
  }
  return next
}
