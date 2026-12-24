import { useMemo, useSyncExternalStore } from 'react'
import { relayBindings } from '../modules/relay/bindings'

function localBindings(userId: string) {
  const key = 'codename.bindings.v1.' + userId
  function read() {
    try { return localStorage.getItem(key) } catch { return null }
  }
  function subscribe(update: () => void) {
    function changed(event: StorageEvent) {
      if (event.key === null || event.key === key) update()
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
      window.dispatchEvent(new Event(key))
    } catch { return 'This browser could not save the shortcut.' }
    return undefined
  }
  return {subscribe, read, save, snapshot:read, error:() => ''}
}

export function useShortcutStorage(userId: string) {
  const store = useMemo(() => relayBindings(userId) ?? localBindings(userId), [userId])
  useSyncExternalStore<unknown>(store.subscribe, store.snapshot)
  return [store.read, store.save, store.error()] as const
}
