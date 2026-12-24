import { StatusBadge } from '../../design/controls'
import { money } from '../../design/format'
import type { DemoState, Material, OrderStatus } from '../../core'

export interface BuyingProps {
  page: 'catalog' | 'orders'
  path: string
  state: DemoState
  userId: string
  navigate: (path: string) => void
}

export const currency = (cents: number) => money(cents, true)
export { formatQuantity as number, formatEventDay as date } from '../../design/format'

export const family = (material: Material) => {
  if (material.id === 'al-plate') return 'Aluminum'
  if (material.id === 'ss-tube') return 'Stainless steel'
  return 'Carbon steel'
}

const photos = import.meta.glob<string>('./materials/*.jpg', {eager:true, query:'?url', import:'default'})
export const materialImage = (material: Material) => photos[`./materials/${material.id}.jpg`]

export const statusNames: Record<OrderStatus, string> = {
  pending: 'Awaiting approval', approved: 'Approved', declined: 'Declined',
  issued: 'PO issued', shipped: 'In transit', received: 'Received',
}

export function Status({ status }: { status: OrderStatus }) {
  const tone = {pending:'warning', approved:'success', declined:'danger', issued:'info', shipped:'info', received:'success'} as const
  return <StatusBadge tone={tone[status]}>{statusNames[status]}</StatusBadge>
}
