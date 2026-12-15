import { useCallback, useMemo, useSyncExternalStore } from 'react'

const unavailableStorage = new Map<string, string>()

function preference<T>(key: string, parse: (value: string | null) => T) {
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

function usePreference<T>(store: ReturnType<typeof preference<T>>) {
  return [useSyncExternalStore(store.subscribe, store.read), store.set] as const
}

export function useDrawerOpen(userId: string) {
  return usePreference(useMemo(() => preference('codename.navigation.v1.' + userId + '.sidebar.drawerOpen',
    value => value === 'true'), [userId]))
}

// Keep existing compact preferences. Intermediate widths are stored in CSS pixels.
export type SidebarSize = 'compact' | 'full' | number
function parseWidth(value: string | null): number | 'full' {
  const width = Number(value)
  return Number.isFinite(width) && width > 0 ? width : 'full'
}

export function useSidebarSize(userId: string) {
  const prefix = 'codename.navigation.v1.' + userId + '.sidebar.'
  const [size, setSize] = usePreference(useMemo(() => preference<SidebarSize>(prefix + 'compact',
    value => value === 'true' || value === 'compact' ? 'compact' : parseWidth(value)), [prefix]))
  const [savedWidth, saveWidth] = usePreference(useMemo(() => preference(prefix + 'width', parseWidth), [prefix]))

  // A numeric size is already persisted. Preserve it when switching to a preset,
  // including widths chosen before the separate width preference existed.
  const resize = useCallback((next: SidebarSize) => {
    if (typeof size === 'number' && typeof next !== 'number') saveWidth(size)
    setSize(next)
  }, [size, saveWidth, setSize])

  return {size, resize, lastWidth: typeof size === 'number' ? size : savedWidth}
}
