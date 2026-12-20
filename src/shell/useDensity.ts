import { useInsertionEffect, useMemo } from 'react'
import { preference, usePreference } from './usePreference'

export const densities = ['Standard', 'Compact'] as const
export type Density = typeof densities[number]
export function density(value: string | null): Density {
  return densities.find(option => option === value) ?? 'Standard'
}

// The demo has a single workspace on this origin. A production preference
// adapter supplies the authenticated workspace and user ids at this boundary.
export function useDensity(userId: string, workspaceId = 'demo') {
  const key = 'codename.density.v1.' + encodeURIComponent(workspaceId) + '/' + encodeURIComponent(userId)
  const [choice, change] = usePreference(useMemo(() => preference(key, density), [key]))
  // Select the stylesheet's density before any descendant measures the rail,
  // tabs or pane positions. Only the existing document root is needed here.
  useInsertionEffect(() => {
    const root = document.documentElement
    root.dataset.density = choice.toLowerCase()
    return () => { delete root.dataset.density }
  }, [choice])
  return {choice, change}
}
