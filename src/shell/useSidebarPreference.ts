import { useMemo, useSyncExternalStore } from 'react'

const unavailableStorage = new Map<string, boolean>()

export function useSidebarPreference(userId: string, layout: 'compact' | 'drawerOpen') {
  const preference = useMemo(() => {
    const key = 'codename.navigation.v1.' + userId + '.sidebar.' + layout
    function read() {
      if (unavailableStorage.has(key)) return unavailableStorage.get(key)!
      try { return localStorage.getItem(key) === 'true' } catch { return false }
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
    function set(value: boolean | ((previous: boolean) => boolean)) {
      const previous = read()
      const next = typeof value === 'function' ? value(previous) : value
      if (previous === next) return
      try {
        localStorage.setItem(key, String(next))
        unavailableStorage.delete(key)
      } catch { unavailableStorage.set(key, next) }
      window.dispatchEvent(new Event(key))
    }
    return {read, subscribe, set}
  }, [userId, layout])
  return [useSyncExternalStore(preference.subscribe, preference.read), preference.set] as const
}
