import { useMemo, useSyncExternalStore } from 'react'

const workspace: string | undefined = import.meta.env.VITE_RELAY_WORKSPACE

function localBindings(userId: string, primaryEnter: string) {
  const key = 'codename.bindings.v1.' + userId
  const legacy = 'codename.relay.email-send.v1.' + JSON.stringify([null,userId])
  function read() {
    try {
      const raw = localStorage.getItem(key)
      // Never silently change the physical key that sends an existing draft.
      const prior = localStorage.getItem(legacy)
      if (prior !== 'Enter' && prior !== primaryEnter) return raw
      return JSON.stringify({email:prior === 'Enter' ? prior : 'Mod+Enter', ...JSON.parse(raw ?? '{}')})
    } catch { return null }
  }
  function subscribe(update: () => void) {
    function changed(event: StorageEvent) {
      if (event.key === null || event.key === key || event.key === legacy) update()
    }
    window.addEventListener('storage', changed)
    window.addEventListener(key, update)
    return () => {
      window.removeEventListener('storage', changed)
      window.removeEventListener(key, update)
    }
  }
  function save(raw: string) {
    try {
      localStorage.setItem(key, raw)
      localStorage.removeItem(legacy)
      window.dispatchEvent(new Event(key))
    } catch { return 'This browser could not save the shortcut.' }
  }
  return {subscribe, read, save, snapshot:read, error:() => ''}
}

// The server owns connected preferences. Never copy a demo user's local
// bindings into an authenticated account with a matching display ID.
function connectedBindings(workspaceId: string, userId: string) {
  const url = '/api/relay/bindings?' + new URLSearchParams({workspaceId,userId})
  let revision = -1
  let snapshot = {raw:null as string | null, error:''}
  let notify = () => {}
  let channel: BroadcastChannel | undefined
  let loading: AbortController | undefined
  let writing = false
  const request = {cache:'no-store', redirect:'error'} as const

  function publish(raw: string | null, error = '') {
    snapshot = {raw, error}
    notify()
  }

  async function refresh(error = '') {
    if (writing) return
    loading?.abort()
    const controller = loading = new AbortController()
    try {
      const response = await fetch(url, {...request, signal:AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])})
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (!Number.isSafeInteger(data.revision) || data.revision < 0 || !data.overrides || typeof data.overrides !== 'object') throw new Error()
      if (controller.signal.aborted) return
      revision = data.revision
      publish(JSON.stringify(data.overrides), error)
    } catch {
      if (controller.signal.aborted) return
      revision = -1
      publish(null, 'Could not load shortcuts. Check your workspace session and try again.')
    }
  }

  function subscribe(update: () => void) {
    notify = update
    const reload = () => { void refresh() }
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(url)
      channel.onmessage = reload
    }
    window.addEventListener('focus', reload)
    reload()
    return () => {
      loading?.abort()
      channel?.close()
      channel = undefined
      notify = () => {}
      window.removeEventListener('focus', reload)
    }
  }

  // Serialize rapid edits. Only the latest pending snapshot has to follow
  // the in-flight one. A stale tab cannot silently overwrite another user edit.
  async function flush(raw: string) {
    writing = true
    try {
      const response = await fetch(url, {...request, method:'PUT', signal:AbortSignal.timeout(12000),
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({revision, overrides:JSON.parse(raw)})})
      if (!response.ok) throw new Error()
      revision++
      writing = false
      channel?.postMessage('updated')
      if (snapshot.raw !== null && snapshot.raw !== raw) void flush(snapshot.raw)
    } catch {
      writing = false
      revision = -1
      publish(null, 'Could not save shortcuts. Reloading your settings…')
      void refresh('Could not save shortcuts. Check your latest settings and retry the change.')
    }
  }

  function save(raw: string) {
    if (revision < 0) {
      void refresh()
      return 'Wait for your workspace shortcuts to load, then try again.'
    }
    loading?.abort()
    publish(raw)
    if (!writing) void flush(raw)
  }
  return {subscribe, read:() => snapshot.raw, save, snapshot:() => snapshot, error:() => snapshot.error}
}

export function useShortcutStorage(userId: string, primaryEnter: string) {
  const store = useMemo(() => workspace ? connectedBindings(workspace, userId) : localBindings(userId, primaryEnter), [userId, primaryEnter])
  useSyncExternalStore<unknown>(store.subscribe, store.snapshot)
  return [store.read, store.save, store.error()] as const
}
