import { useShortcut } from '../shell/KeyBindings'
import { MotionList } from '../shell/MotionList'
import { OrderActionLabel } from '../shell/OrderActionLabel'
import { OverlayPresence } from '../shell/OverlayPresence'
import { SelectControl } from '../shell/SelectControl'
import { memo, useState } from 'react'
import { ChevronLeft, ClipboardList, Package, Search, Truck } from 'lucide-react'
import { can, materials, repository, suppliers, type Material, type Supplier, type Order, type OrderStatus } from '../core'
import { currency, date, materialImage, Modal, number, Status, statusNames, type BuyingProps } from './shared'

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
    <div className="buy-order-name"><img src={materialImage(material)} alt=""/><div><small>{order.poId ?? order.id}</small>
      <strong>{material.name}</strong><span>{supplier.name}</span></div></div>
    <div className="buy-order-qty"><strong>{number(order.quantity)} {material.unit}</strong><small>{currency(order.unitCents * order.quantity)}</small></div>
    <div className="buy-order-status"><Status status={order.status}/><small>{date(order.createdAt)}</small></div>
  </a>
})

export function Orders({ state, userId, navigate }: BuyingProps) {
  const [filter, setFilter] = useState('')
  const searchKey = useShortcut('search')
  const [search, setSearch] = useState('')
  const lookup = search.trim().toLowerCase()
  const orders = state.orders.map(order => ({
    order, material: materials.find(m => m.id === order.materialId)!,
    supplier: suppliers.find(s => s.id === order.supplierId)!,
  })).filter(({ order, material, supplier }) => (!filter || order.status === filter) &&
    [order.id, order.poId, material.name, supplier.name].join(' ').toLowerCase().includes(lookup))
    .sort((a, b) => b.order.createdAt.localeCompare(a.order.createdAt))
  return <div className="buy-page">
    <header className="buy-section-head buy-page-head"><div><h1>Purchase orders</h1>
      <p>Manage material requests, finance decisions, and shipments.</p></div>
      {can(state, userId, 'request') && <button className="buy-primary" onClick={() => navigate('catalog')}>Source materials</button>}
    </header>
    <section className="buy-panel">
      <div className="buy-panel-head"><h2>Requests &amp; orders</h2><small>{orders.length} {orders.length === 1 ? 'record' : 'records'}</small></div>
      <div className="buy-order-filters"><label className="buy-search"><Search size={17}/>
        <input placeholder="Search by ID, material, or supplier…" aria-keyshortcuts={searchKey} aria-label="Search orders" value={search} onChange={event => setSearch(event.target.value)}/></label>
        <SelectControl value={filter} aria-label="Filter orders by status" onChange={event => setFilter(event.target.value)}>
          <option value="">All statuses</option>
          {(Object.keys(statusNames) as OrderStatus[]).map(status => <option key={status} value={status}>{statusNames[status]}</option>)}
        </SelectControl>
      </div>
      <MotionList className="buy-orders-grid">{orders.map(({ order, material, supplier }) =>
        <OrderRow key={order.id} order={order} material={material} supplier={supplier} navigate={navigate}/>)}
      </MotionList>
      {!orders.length && <div className="buy-empty"><ClipboardList/><h3>No matching requests or orders</h3>
        {(filter || search) && <button className="buy-secondary" onClick={() => { setFilter(''); setSearch('') }}>Clear filters</button>}</div>}
    </section>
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
    <div><button className="buy-back" onClick={() => navigate('orders')}><ChevronLeft size={16}/><span className="icon-label">Purchase orders</span></button></div>
    <header className="buy-section-head buy-page-head">
      <div><h1>{order.poId ? 'Purchase order' : 'Purchase request'} <span>{order.poId ?? order.id}</span></h1>
        <p>Requested by {personName(order.requestedBy)} on {date(order.createdAt)}.</p></div><Status status={order.status}/>
    </header>
    <div className="buy-detail-columns"><div className="buy-panel">
      <div className="buy-panel-head"><h2>Purchase details</h2></div>
      <div className="buy-detail-body">
        <div className="buy-order-item"><img src={materialImage(material)} alt=""/><div><span className="buy-grade">{material.grade}</span>
          <h3>{material.name}</h3><p>{material.spec}</p></div></div>
        <dl className="buy-facts"><dt>Request ID</dt><dd>{order.id}</dd>
          <dt>Supplier</dt><dd>{supplier.name}</dd><dt>Quantity</dt><dd>{number(order.quantity)} {material.unit}</dd>
          <dt>Unit price</dt><dd>{currency(order.unitCents)} / {material.unit}</dd>
          <dt>Quoted lead time</dt><dd>{order.leadDays} days</dd><dt>Payment terms</dt><dd>{order.terms}</dd>
          <dt>Material total</dt><dd><strong>{currency(order.quantity * order.unitCents)}</strong></dd>
        </dl>
        {order.note && <div className="buy-note"><strong>Request note</strong><p>{order.note}</p></div>}
        {next.length > 0 && <div className="buy-actions">{next.map(status =>
          <button className={status === 'declined' ? 'buy-secondary' : 'buy-primary'} key={status} onClick={() => {
            setAction(status); setNote(''); setError('')
          }}><OrderActionLabel status={status}>{actionLabels[status]}</OrderActionLabel></button>)}</div>}
      </div>
    </div>
    <div className="buy-panel"><div className="buy-panel-head"><h2>Order activity</h2></div>
      <div className="buy-detail-body">
        {order.poId && <div className="buy-tracking"><div>{order.status === 'received' ? <Package size={20}/> : <Truck size={20}/>}
          <strong className="icon-label">Simulated tracking</strong></div><p>{shipped ? `Tracking ID: DEMO-${order.poId}` : 'Waiting for simulated dispatch.'}</p></div>}
        <ol className="buy-timeline">{order.history.map((event, i) =>
          <li key={i}><span className="buy-timeline-mark"><span className="checkmark" aria-hidden="true" /></span>
            <strong className="icon-label">{historyNames[event.status]}</strong>
            <div className="buy-event-details"><small>{personName(event.actorId)} · {date(event.at)}</small>
              {event.note && event.note !== order.note && <p>{event.note}</p>}</div></li>)}</ol>
      </div>
    </div></div>
    <OverlayPresence>
      {action && <Modal title={actionLabels[action] ?? 'Update order'} dismiss={() => { if (!busy) setAction(undefined) }}>
        <form onSubmit={event => { event.preventDefault(); void transition() }}>
          <p className="buy-intro">{number(order.quantity)} {material.unit} of {material.name.toLowerCase()} from {supplier.name} · {currency(order.quantity * order.unitCents)}.</p>
          <label className="buy-field">{action === 'declined' ? 'Reason for decline' : 'Shared activity note (optional)'}<textarea required={action === 'declined'} maxLength={240} rows={3} value={note} onChange={event => setNote(event.target.value)}/></label>
          {error && <p className="buy-error" role="alert">{error}</p>}
          <div className="buy-actions"><button type="button" className="buy-secondary" disabled={busy} onClick={() => setAction(undefined)}>Cancel</button>
            <button type="submit" className="buy-primary" disabled={busy || !next.includes(action)}>
              {busy ? 'Saving…' : <OrderActionLabel status={action}>{actionLabels[action]}</OrderActionLabel>}</button></div>
        </form>
      </Modal>}
    </OverlayPresence>
  </div>
}
