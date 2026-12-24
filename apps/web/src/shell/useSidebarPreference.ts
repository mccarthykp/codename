import { useCallback, useMemo } from 'react'
import { preference, usePreference } from './usePreference'

export function useDrawerOpen(userId: string) {
  return usePreference(useMemo(() => preference('codename.navigation.v1.' + userId + '.sidebar.drawerOpen',
    value => value === 'true'), [userId]))
}

// Keep existing compact preferences. Intermediate widths are stored in CSS pixels.
export type SidebarSize = 'compact' | 'full' | 'default' | number
function parseWidth(value: string | null): number | 'full' | 'default' {
  if (value === null || value === 'default') return 'default'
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
