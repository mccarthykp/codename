import { useEffect, useReducer } from 'react'
import type { Delegation } from '../core'

// Timers can be delayed in background tabs. Reschedule on resume, including
// when a tab receives the new snapshot just before its clock reaches startsAt.
export function useDelegationExpiry(grant?: Delegation) {
  const [, refresh] = useReducer(value => value + 1, 0)
  const {startsAt, expiresAt} = grant ?? {}
  useEffect(() => {
    if (startsAt === undefined || expiresAt === undefined) return
    let timer: number
    const check = () => {
      window.clearTimeout(timer)
      const now = Date.now()
      const next = now < startsAt ? startsAt : expiresAt
      if (next > now) timer = window.setTimeout(check, Math.min(next - now, 2_147_483_647))
      refresh()
    }
    check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [startsAt, expiresAt])
}
