import { useSyncExternalStore } from 'react'

// Share the snapshot across tabs. Private browsing may deny persistent storage.
const unavailableStorage = new Map<string, string>()

export function preference<T>(key: string, parse: (value: string | null) => T) {
  function read() {
    try { return parse(unavailableStorage.get(key) ?? localStorage.getItem(key)) }
    catch { return parse(null) }
  }
  function subscribe(update: () => void) {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) {
        unavailableStorage.delete(key)
        update()
      }
    }
    window.addEventListener('storage', sync)
    window.addEventListener(key, update)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(key, update)
    }
  }
  function set(value: T | ((previous: T) => T)) {
    const previous = read()
    const next = value instanceof Function ? value(previous) : value
    if (previous === next) return
    try {
      localStorage.setItem(key, String(next))
      unavailableStorage.delete(key)
    } catch { unavailableStorage.set(key, String(next)) }
    window.dispatchEvent(new Event(key))
  }
  return {read, subscribe, set}
}

export function usePreference<T>(store: ReturnType<typeof preference<T>>) {
  return [useSyncExternalStore(store.subscribe, store.read), store.set] as const
}
