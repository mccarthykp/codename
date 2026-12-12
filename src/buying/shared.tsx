import { useOverlayFade } from '../shell/OverlayPresence'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { DemoState, Material, OrderStatus } from '../core'

export interface BuyingProps {
  page: 'catalog' | 'orders'
  path: string
  state: DemoState
  userId: string
  navigate: (path: string) => void
}

export const currency = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
export const number = (value: number) => new Intl.NumberFormat('en-US').format(value)
export const date = (value: string) => new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
}).format(new Date(value))

export const family = (material: Material) => {
  if (material.id === 'al-plate') return 'Aluminum'
  if (material.id === 'ss-tube') return 'Stainless steel'
  return 'Carbon steel'
}

export const materialImage = (material: Material) =>
  `${import.meta.env.BASE_URL}materials/${material.id}.jpg`

export const statusNames: Record<OrderStatus, string> = {
  pending: 'Awaiting approval', approved: 'Approved', declined: 'Declined',
  issued: 'PO issued', shipped: 'In transit', received: 'Received',
}

export function Status({ status }: { status: OrderStatus }) {
  return <span className={`buy-status buy-status-${status}`}>{statusNames[status]}</span>
}

export function Modal({ title, dismiss, children }: {
  title: string; dismiss: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => { dialog?.close() }
  }, [])
  useOverlayFade(ref)
  return <dialog className="buy-modal" ref={ref} onCancel={event => {
    event.preventDefault()
    dismiss()
  }} aria-label={title}>
    <div className="overlay-scroll">
      <div className="buy-modal-head"><h2>{title}</h2>
        <button type="button" className="buy-icon-button close-button" onClick={dismiss} aria-label="Close dialog"><X size={19}/></button>
      </div>
      {children}
    </div>
  </dialog>
}
