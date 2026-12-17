import type { HostedProvider } from '../core/types'

// Browser messages only update presentation. The server handles verified identities.
export const sampleKey = 'demo-key'
export const authorizationMessage = 'codename:demo-authorization'

const providers = (import.meta.env.VITE_AGENT_SIGN_IN_PROVIDERS ?? '').split(',').map((item: string) => item.trim())
const providerOrigins = {openai:'https://auth.openai.com', anthropic:'https://auth.claude.com'}
type Result = 'confirmed' | 'canceled' | 'failed'
export function usesProviderSignIn(provider: HostedProvider) {
  return providers.includes(provider)
}

export function openAuthorization(provider: HostedProvider, complete: (result: Result) => void) {
  if (!usesProviderSignIn(provider)) {
    return openDemoAuthorization(provider, ok => complete(ok ? 'confirmed' : 'canceled'))
  }

  // Reserve the tab during the click, before the asynchronous server request.
  const tab = window.open('about:blank', '_blank')
  if (!tab) return null
  tab.opener = null
  const controller = new AbortController()
  let channel: BroadcastChannel | undefined
  const timeout = window.setTimeout(() => finish('failed'), 10 * 60 * 1000)
  function cleanup() {
    controller.abort()
    window.clearTimeout(timeout)
    channel?.close()
    tab?.close()
  }
  function finish(result: Result) {
    if (controller.signal.aborted) return
    cleanup()
    complete(result)
  }

  // The provider can sever window.opener via cross-origin isolation. The final
  // same-origin callback returns only a status on a per-request channel.
  void fetch('/api/agent/auth/' + provider + '/start', {
    method:'POST', credentials:'same-origin', redirect:'error', signal:controller.signal,
  }).then(async response => {
    if (!response.ok) throw new Error()
    const {url, requestId} = await response.json()
    if (controller.signal.aborted) return
    if (tab.closed) return finish('canceled')
    if (new URL(url).origin !== providerOrigins[provider] || !/^[\w-]{43}$/.test(requestId)) throw new Error()
    channel = new BroadcastChannel('codename:signin:' + requestId)
    channel.onmessage = ({data}) => finish(data === 'confirmed' || data === 'canceled' ? data : 'failed')
    tab.location.replace(url)
  }).catch(() => finish('failed'))
  return cleanup
}

function openDemoAuthorization(provider: HostedProvider, complete: (approved: boolean) => void) {
  const state = crypto.randomUUID()
  const url = new URL('authorize.html', window.location.href)
  url.hash = new URLSearchParams({provider, state}).toString()
  const tab = window.open(url, '_blank')
  if (!tab) return null

  function receive(event: MessageEvent) {
    if (event.origin !== location.origin || event.source !== tab) return
    const reply = event.data
    if (reply?.type !== authorizationMessage || reply.state !== state ||
        reply.provider !== provider || typeof reply.approved !== 'boolean') return
    cleanup()
    complete(reply.approved)
  }

  // Closing the tab manually must release the pending form too.
  const timer = window.setInterval(() => {
    if (!tab.closed) return
    cleanup()
    complete(false)
  }, 500)
  function cleanup() {
    window.clearInterval(timer)
    window.removeEventListener('message', receive)
    tab?.close()
  }
  window.addEventListener('message', receive)
  return cleanup
}
