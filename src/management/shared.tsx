import { Card } from '../design/patterns'
import { useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import type { DemoState } from '../core'

export interface ManagementProps {
  state: DemoState
  userId: string
  path: string
  noticeVisit: number
  navigate: (path: string) => void
}

// A notification may target another pill on the current route. Reset just the
// selection on navigation, keeping the page, toolbar and shared panels mounted.
export function useRouteTab<T extends string>(path: string, visit: number, initial: T) {
  const [tab, setTab] = useState({path, visit, value: initial})
  if (tab.path !== path || tab.visit !== visit) setTab({path, visit, value: initial})
  return [tab.value, (value: T) => {
    if (value !== tab.value) setTab({path, visit, value})
  }] as const
}

export { money, formatMoney, formatReportDay as day } from '../design/format'
export const messageOf = (error: unknown) => error instanceof Error ? error.message : 'The change could not be saved. Please try again.'

export function AccessMessage() {
  return <Card className="mg mg-panel mg-empty"><LockKeyhole aria-hidden="true" />
    <h1>Access restricted</h1><p>Your administrator manages access to this view.</p></Card>
}

export function Feedback({ error, success }: { error?: string, success?: string }) {
  if (error) return <p className="mg-feedback error" role="alert">{error}</p>
  return success ? <p className="mg-feedback" role="status">{success}</p> : null
}
