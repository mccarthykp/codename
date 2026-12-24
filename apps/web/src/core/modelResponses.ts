import { modelProvider, type ModelMenu } from './agent.js'
import { effortLevels, modelProviders, type EffortLevel, type ModelSession, type SeatLimit, type WorkspaceModel } from './types.js'

type Spend = {user:string; model:string; requests:number; tokens:number; usedNanoUsd:number; reservedNanoUsd:number}
export type Seat = SeatLimit & {id:string; name:string; title:string; role:string}
export type ModelSettings = Omit<WorkspaceModel,'overrides'> & {
  period:string; seats:Seat[]; usage:Spend[]; canReadUsage:boolean; canManage:boolean
}

// A session can expire or the host can run a different catalog version. Never
// infer permissions from a partial response or carry settings across a failed read.
function record(value:unknown): value is Record<string,unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function count(value:unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function list(value:unknown, valid:(id:string)=>boolean): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && valid(id)) &&
    new Set(value).size === value.length
}

function efforts(value:unknown): value is EffortLevel[] {
  return list(value,id => effortLevels.some(level => level === id)) && value.length > 0
}

export function readModelMenu(value:unknown): ModelMenu | null {
  if (!record(value) || !list(value.models,id => !!modelProvider(id)) || !value.models.length ||
      !efforts(value.effortLevels)) return null
  return {models:value.models, effortLevels:value.effortLevels}
}

export function readModelSession(value:unknown, userId:string): ModelSession | null {
  if (!record(value) || value.userId !== userId || !userId || value.enabled !== true ||
      typeof value.codenameModel !== 'boolean' || typeof value.workspaceModel !== 'boolean' ||
      !Array.isArray(value.models) || !Array.isArray(value.effortLevels)) return null
  const {codenameModel, workspaceModel} = value
  if (!codenameModel && !workspaceModel) return null
  const menu = readModelMenu(value)
  if (value.models.length && (!workspaceModel || !menu)) return null
  if (!value.models.length && value.effortLevels.length) return null
  return {userId, codenameModel, workspaceModel, menu}
}

function providers(value:unknown): value is ModelSettings['providers'] {
  if (!record(value)) return false
  return Object.entries(value).every(([id,provider]) => {
    const matches = (model:string) => modelProvider(model) === id
    return Object.hasOwn(modelProviders,id) && record(provider) &&
      Object.keys(provider).every(field => field === 'enabled' || field === 'models' || field === 'roles') &&
      typeof provider.enabled === 'boolean' &&
      list(provider.models,matches) && record(provider.roles) &&
      Object.entries(provider.roles).every(([model,roles]) => matches(model) && list(roles, role => !!role))
  })
}

function seat(value:unknown): value is Seat {
  return record(value) && typeof value.id === 'string' && !!value.id && typeof value.name === 'string' &&
    typeof value.role === 'string' && typeof value.title === 'string' && typeof value.paused === 'boolean' &&
    (value.allowanceMicroUsd === null || count(value.allowanceMicroUsd)) && count(value.topUpMicroUsd)
}

function spend(value:unknown): value is Spend {
  return record(value) && typeof value.user === 'string' && typeof value.model === 'string' &&
    count(value.requests) && count(value.tokens) && count(value.usedNanoUsd) && count(value.reservedNanoUsd)
}

export function readModelSettings(value:unknown): ModelSettings {
  if (!record(value) || !count(value.revision) || typeof value.enabled !== 'boolean' ||
      !count(value.defaultMicroUsd) || !count(value.workspaceMicroUsd) || !efforts(value.effortLevels) ||
      !providers(value.providers) || typeof value.period !== 'string' || !/^\d{4}-(0[1-9]|1[012])$/.test(value.period) ||
      typeof value.canManage !== 'boolean' || typeof value.canReadUsage !== 'boolean' ||
      !Array.isArray(value.seats) || !value.seats.every(seat) || !Array.isArray(value.usage) ||
      !value.usage.every(spend) || (!value.canReadUsage && value.usage.length)) {
    throw new Error('Invalid workspace model response.')
  }
  const {revision,enabled,providers:configured,defaultMicroUsd,workspaceMicroUsd,effortLevels,
    period,canManage,canReadUsage,seats,usage} = value
  return {revision,enabled,providers:configured,defaultMicroUsd,workspaceMicroUsd,effortLevels,
    period,canManage,canReadUsage,seats,usage}
}
