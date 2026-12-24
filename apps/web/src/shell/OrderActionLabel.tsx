import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { OrderStatus } from '../core'

export function OrderActionLabel({ status, children }: { status: OrderStatus, children: ReactNode }) {
  if (status !== 'approved' && status !== 'declined') return children
  return <>
    {status === 'approved' ? <span className="checkmark" aria-hidden="true" /> : <X size={16} aria-hidden="true" />}
    <span className="icon-label">{children}</span>
  </>
}
