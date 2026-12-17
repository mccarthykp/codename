import type { WorkspaceModel } from './types.js'

// This demo persists only provider metadata. Never spread arbitrary form data
// into the snapshot or contact a configured address from a browser.
export function normalizeWorkspaceModel(input: WorkspaceModel): WorkspaceModel {
  const provider = input?.provider
  if (provider !== 'openai' && provider !== 'anthropic' && provider !== 'local') {
    throw new Error('Choose a model provider.')
  }
  const model = typeof input.model === 'string' ? input.model.trim() : ''
  if (!/^[a-z0-9][a-z0-9._:/-]{0,127}$/i.test(model) || /^sk-/i.test(model)) {
    throw new Error('Enter a model ID of up to 128 characters without spaces or credentials.')
  }
  if (provider !== 'local') return {provider, model}

  const endpoint = typeof input.endpoint === 'string' ? input.endpoint.trim() : ''
  if (endpoint.length <= 512 && /^https?:\/\/[^/]/i.test(endpoint) && !/[\s?#@\\]/.test(endpoint)) {
    try {
      const url = new URL(endpoint)
      if (url.hostname && !url.username && !url.password) return {provider, model, endpoint}
    } catch { /* Use the same message for malformed and incomplete URLs. */ }
  }
  throw new Error('Enter an HTTP or HTTPS server URL without credentials, query parameters or a fragment.')
}
