import { effortLevels, type EffortLevel, type ModelProvider, type WorkspaceModel } from './types.js'

// Illustrative choices only. Replace this list with the workspace provider's
// server-side catalog when inference is enabled.
type ModelOption = {id: string; label: string}

export const demoModels: Record<ModelProvider, readonly ModelOption[]> = {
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
  local: [
    {id:'llama3.3:70b', label:'Llama 3.3 70B'},
    {id:'qwen3:8b', label:'Qwen3 8B'},
    {id:'mistral:7b', label:'Mistral 7B'},
  ],
}

export const effortLabels: Record<EffortLevel, string> = {low:'Low', medium:'Medium', high:'High'}

// Older configurations enable all demo levels until an admin narrows the list.
export const enabledEfforts = (config: WorkspaceModel) => config.effortLevels ?? effortLevels

// A legacy hosted selection without a connection method is still editable
// in Settings. Local providers can be explicitly saved without authentication.
export function connectedWorkspaceModel(config: WorkspaceModel | null) {
  return config?.models.length && (config.provider === 'local' || config.method) ? config : null
}

export function modelLabel(provider: ModelProvider, id: string) {
  return demoModels[provider].find(model => model.id === id)?.label ?? id
}

// Keep a previously saved free-form ID selectable only on its original provider.
export function modelOptions(provider: ModelProvider, saved: WorkspaceModel | null) {
  const options = demoModels[provider]
  if (provider !== saved?.provider) return options
  const legacy = saved.models.filter(id => !options.some(option => option.id === id))
  return legacy.length ? [...options, ...legacy.map(id => ({id, label:id}))] : options
}

// This demo persists only provider metadata. Never spread arbitrary form data
// into the snapshot or contact a configured address from a browser.
export function normalizeWorkspaceModel(input: WorkspaceModel): WorkspaceModel {
  const provider = input?.provider
  if (provider !== 'openai' && provider !== 'anthropic' && provider !== 'local') {
    throw new Error('Choose a model provider.')
  }
  if (!Array.isArray(input.models) || !input.models.length) throw new Error('Choose at least one available model.')
  const models = input.models.map(value => {
    const id = typeof value === 'string' ? value.trim() : ''
    if (!/^[a-z0-9][a-z0-9._:/-]{0,127}$/i.test(id) || /^sk-/i.test(id)) throw new Error('Invalid model ID.')
    return id
  })
  if (new Set(models).size !== models.length) throw new Error('Choose each model only once.')
  const levels = input.effortLevels
  if (levels !== undefined && (!Array.isArray(levels) || !levels.length ||
      levels.some(level => !effortLevels.includes(level)) || new Set(levels).size !== levels.length)) {
    throw new Error('Choose one or more available effort levels without duplicates.')
  }
  const selection = levels ? {models, effortLevels:effortLevels.filter(level => levels.includes(level))} : {models}
  const method = input.method
  if (method !== undefined && method !== 'demo-api-key' && !(method === 'demo-sign-in' && provider !== 'local')) {
    throw new Error('Choose a supported connection method.')
  }
  if (provider !== 'local') return method ? {provider, ...selection, method} : {provider, ...selection}

  const endpoint = typeof input.endpoint === 'string' ? input.endpoint.trim() : ''
  if (endpoint.length <= 512 && /^https?:\/\/[^/]/i.test(endpoint) && !/[\s?#@\\]/.test(endpoint)) {
    try {
      const url = new URL(endpoint)
      if (url.hostname && !url.username && !url.password) {
        return method === 'demo-api-key' ? {provider, ...selection, endpoint, method} : {provider, ...selection, endpoint}
      }
    } catch { /* Use the same message for malformed and incomplete URLs. */ }
  }
  throw new Error('Enter an HTTP or HTTPS server URL without credentials, query parameters or a fragment.')
}
