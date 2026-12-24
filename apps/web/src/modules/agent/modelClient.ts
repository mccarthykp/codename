export const hostModels = import.meta.env.VITE_WORKSPACE_MODELS === 'server'

// Requests are scoped by the host session. Never follow redirects with a key
// or retry a mutation whose outcome is unknown.
export function modelRequest(path:'' | '/available', signal:AbortSignal, body?:string) {
  return fetch('/api/agent/models' + path, {
    mode:'same-origin', cache:'no-store', redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(12_000)]),
    ...(body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body}),
  })
}
