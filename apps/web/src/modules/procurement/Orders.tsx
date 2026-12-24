import { ActivityFeed, FilterBar, Form, RecordDetail } from '../../design/workflows'
import { Dialog, DialogActions } from '../../design/Dialog'
import { Card, PageHeader } from '../../design/patterns'
import { BackButton, Button, SearchField, TextArea } from '../../design/controls'
import { useShortcut } from '../../shell/KeyBindings'
import { MotionList } from '../../shell/MotionList'
import { OrderActionLabel } from '../../shell/OrderActionLabel'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { SelectControl } from '../../shell/SelectControl'
import { memo, useRef, useState } from 'react'
import { ClipboardList, Package, Truck } from 'lucide-react'
import { can, materials, repository, suppliers, type Material, type Supplier, type Order, type OrderStatus } from '../../core'
import { currency, date, materialImage, number, Status, statusNames, type BuyingProps } from './shared'

const historyNames: Record<OrderStatus, string> = {
  ...statusNames, pending: 'Purchase requested', approved: 'Finance approved', declined: 'Finance declined',
  issued: 'Purchase order issued', shipped: 'Shipment dispatched', received: 'Material received',
}
const actionLabels: Partial<Record<OrderStatus, string>> = {
  approved: 'Approve request', declined: 'Decline request', issued: 'Issue purchase order',
  shipped: 'Simulate dispatch', received: 'Confirm receipt',
}

const OrderRow = memo(function OrderRow({order, material, supplier, navigate}: {
  order: Order
  material: Material
  supplier: Supplier
  navigate: BuyingProps['navigate']
}) {
  return <a className="buy-order-row" href={`#orders/${order.id}`} onClick={event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    navigate(`orders/${order.id}`)
  }}>
    <div className="buy-order-name"><img src={materialImage(material)} alt=""/><div><small>{order.poId ?? order.requestNumber ?? order.id}</small>
      <strong>{material.name}</strong><span>{supplier.name}</span></div></div>
    <div className="buy-order-qty"><strong>{number(order.quantity)} {material.unit}</strong><small>{currency(order.unitCents * order.quantity)}</small></div>
    <div className="buy-order-status"><Status status={order.status}/><small>{date(order.createdAt)}</small></div>
  </a>
})

export function Orders({ state, navigate }: BuyingProps) {
  const dismissingPicker = useRef(false)
  const [filter, setFilter] = useState('')
  const searchKey = useShortcut('search')
  const [search, setSearch] = useState('')
  const lookup = search.trim().toLowerCase()
  const orders = state.orders.map(order => ({
    order, material: materials.find(m => m.id === order.materialId)!,
    supplier: suppliers.find(s => s.id === order.supplierId)!,
  })).filter(({ order, material, supplier }) => (!filter || order.status === filter) &&
    [order.requestNumber ?? order.id, order.poId, material.name, supplier.name].join(' ').toLowerCase().includes(lookup))
    .sort((a, b) => b.order.createdAt.localeCompare(a.order.createdAt))
  return <div className="buy-page">
    <PageHeader className="buy-section-head buy-page-head" title="Purchase orders"
      description="Manage material requests, finance decisions, and shipments."/>
    <Card className="buy-panel"
      onTouchStart={({currentTarget, target, touches}) => {
        // The grid ignores touches while the picker is open. WebKit can retarget
        // the synthesized click to the order underneath after closing the picker.
        dismissingPicker.current = target === currentTarget && touches.length === 1 &&
          CSS.supports('selector(select:open)') && !!currentTarget.querySelector('select:open')
      }}
      onTouchEnd={event => {
        // Some browsers still need the click to dismiss an open picker.
        if (dismissingPicker.current && event.cancelable && !event.currentTarget.querySelector('select:open')) {
          event.preventDefault()
        }
        dismissingPicker.current = false
      }}>
      <div className="buy-panel-head"><h2>Requests &amp; orders</h2><small>{orders.length} {orders.length === 1 ? 'record' : 'records'}</small></div>
      <FilterBar label="Search and filter orders" className="buy-order-filters">
        <SearchField className="buy-search" placeholder="Search by ID, material, or supplier…"
          aria-keyshortcuts={searchKey} aria-label="Search orders" value={search} onValueChange={setSearch}/>
        <SelectControl value={filter} aria-label="Filter orders by status" onChange={event => setFilter(event.target.value)}>
          <option value="">All statuses</option>
          {(Object.keys(statusNames) as OrderStatus[]).map(status => <option key={status} value={status}>{statusNames[status]}</option>)}
        </SelectControl>
      </FilterBar>
      <MotionList className="buy-orders-grid">{orders.map(({ order, material, supplier }) =>
        <OrderRow key={order.id} order={order} material={material} supplier={supplier} navigate={navigate}/>)}
      </MotionList>
      {!orders.length && <div className="buy-empty"><ClipboardList/><h3>No matching requests or orders</h3>
        {(filter || search) && <Button variant="outline" onClick={() => { setFilter(''); setSearch('') }}>Clear filters</Button>}</div>}
    </Card>
  </div>
}

export function OrderDetail({ order, state, userId, navigate }: BuyingProps & { order: Order }) {
  const personName = (id: string) => state.users.find(user => user.id === id)?.name ?? id
  const [action, setAction] = useState<OrderStatus>()
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const material = materials.find(m => m.id === order.materialId)!
  const supplier = suppliers.find(s => s.id === order.supplierId)!
  const shipped = order.history.find(event => event.status === 'shipped')
  const next: OrderStatus[] = []
  if (order.status === 'pending' && can(state, userId, 'review') && order.requestedBy !== userId) next.push('declined', 'approved')
  if (can(state, userId, 'fulfill')) {
    if (order.status === 'approved') next.push('issued')
    if (order.status === 'issued') next.push('shipped')
    if (order.status === 'shipped') next.push('received')
  }
  async function transition() {
    if (!action || busy) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(userId, { type: 'transition', orderId: order.id, status: action, note: note.trim() })
      setAction(undefined)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to update this order.')
    } finally { setBusy(false) }
  }
  return <div className="buy-page">
    <div><BackButton className="buy-back" onClick={() => navigate('orders')}>Purchase orders</BackButton></div>
    <PageHeader className="buy-section-head buy-page-head"
      title={order.poId ? 'Purchase order' : 'Purchase request'}
      description={<>Requested by {personName(order.requestedBy)} on {date(order.createdAt)}.</>}/>
    <div className="buy-detail-columns"><Card className="buy-panel">
      <div className="buy-panel-head"><h2>Purchase details</h2></div>
      <div className="buy-detail-body">
        <div className="buy-order-item"><img src={materialImage(material)} alt=""/><div><span className="buy-grade">{material.grade}</span>
          <h3>{material.name}</h3><p>{material.spec}</p></div></div>
        <RecordDetail fields={[
          {label: order.poId ? 'PO ID' : 'Request ID', value: order.poId ?? order.requestNumber ?? order.id},
          {label: 'Status', value: <Status status={order.status}/>},
          ...(order.poId ? [{label: 'Request ID', value: order.requestNumber ?? order.id}] : []),
          {label: 'Supplier', value: supplier.name},
          {label: 'Quantity', value: <>{number(order.quantity)} {material.unit}</>},
          {label: 'Unit price', value: <>{currency(order.unitCents)} / {material.unit}</>},
          {label: 'Quoted lead time', value: <>{order.leadDays} days</>},
          {label: 'Payment terms', value: order.terms},
          {label: 'Material total', value: <><strong>{currency(order.quantity * order.unitCents)}</strong></>},
        ]}/>
        {order.note && <div className="buy-note"><strong>Request note</strong><p>{order.note}</p></div>}
        {next.length > 0 && <div className="buy-actions">{next.map(status =>
          <Button variant={status === 'declined' ? 'outline' : 'primary'} key={status} onClick={() => {
            setAction(status); setNote(''); setError('')
          }}><OrderActionLabel status={status}>{actionLabels[status]}</OrderActionLabel></Button>)}</div>}
      </div>
    </Card>
    <Card className="buy-panel"><div className="buy-panel-head"><h2>Order activity</h2></div>
      <div className="buy-detail-body">
        {order.poId && <div className="buy-tracking"><div>{order.status === 'received' ? <Package size={20}/> : <Truck size={20}/>}
          <strong className="icon-label">Simulated tracking</strong></div><p>{shipped ? `Tracking ID: DEMO-${order.poId}` : 'Waiting for simulated dispatch.'}</p></div>}
        <ActivityFeed items={order.history.map((event, i) => ({
          id: String(i), title: historyNames[event.status], actor: personName(event.actorId),
          at: <time dateTime={event.at}>{date(event.at)}</time>,
          detail: event.note !== order.note ? event.note : undefined,
        }))}/>
      </div>
    </Card></div>
    <OverlayPresence>
      {action && <Dialog confirmation title={actionLabels[action] ?? 'Update order'} close={() => { if (!busy) setAction(undefined) }}
        description={<>{number(order.quantity)} {material.unit} of {material.name.toLowerCase()} from {supplier.name} · {currency(order.quantity * order.unitCents)}.</>}>
        <Form onSubmit={event => { event.preventDefault(); void transition() }}>
          <label>{action === 'declined' ? 'Reason for decline' : 'Shared activity note (optional)'}<TextArea required={action === 'declined'} maxLength={240} rows={3} value={note} onChange={event => setNote(event.target.value)}/></label>
          {error && <p className="buy-error" role="alert">{error}</p>}
          <DialogActions><Button type="button" variant="outline" disabled={busy} onClick={() => setAction(undefined)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy || !next.includes(action)}>
              {busy ? 'Saving…' : <OrderActionLabel status={action}>{actionLabels[action]}</OrderActionLabel>}</Button></DialogActions>
        </Form>
      </Dialog>}
    </OverlayPresence>
  </div>
}
