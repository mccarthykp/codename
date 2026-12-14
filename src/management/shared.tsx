import type { ReactNode } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
import { LockKeyhole, X } from 'lucide-react'
import { useOverlayFade } from '../shell/OverlayPresence'
import { useBackdropDismiss } from '../shell/useBackdropDismiss'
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

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
export const money = (cents: number, exact = false) => (exact ? currency : dollars).format(cents / 100)
export const day = (value: string) => new Date(value.length === 10 ? value + 'T12:00:00Z' : value)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
export const messageOf = (error: unknown) => error instanceof Error ? error.message : 'The change could not be saved. Please try again.'

export function AccessMessage() {
  return <section className="mg mg-panel mg-empty"><LockKeyhole aria-hidden="true" />
    <h1>Access restricted</h1><p>Your administrator manages access to this view.</p></section>
}

export function Dialog({ title, close, children, confirmation }: {
  title: string; close: () => void; children: ReactNode; confirmation: boolean
}) {
  const backdrop = useBackdropDismiss(confirmation ? undefined : close)
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  useOverlayFade(ref)
  return <dialog {...backdrop} ref={ref} className="mg mg-dialog" aria-labelledby="mg-dialog-title" onCancel={event => { event.preventDefault(); event.stopPropagation(); close() }}>
    <div className="overlay-scroll">
      <div className="mg-dialog-heading"><h2 id="mg-dialog-title">{title}</h2>
        <button className="mg-icon-btn close-button" type="button" aria-label="Close dialog" onClick={close}><X size={19} /></button></div>
      {children}
    </div>
  </dialog>
}

export function Feedback({ error, success }: { error?: string, success?: string }) {
  if (error) return <p className="mg-feedback error" role="alert">{error}</p>
  return success ? <p className="mg-feedback" role="status">{success}</p> : null
}
