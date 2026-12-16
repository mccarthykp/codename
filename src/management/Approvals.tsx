import { MotionList } from '../shell/MotionList'
import { OrderActionLabel } from '../shell/OrderActionLabel'
import { OverlayPresence } from '../shell/OverlayPresence'
import { ViewTabs } from '../shell/ViewTabs'
import { useState, type FormEvent } from 'react'
import { ClipboardPenLine } from 'lucide-react'
import { can, materials, repository, suppliers } from '../core'
import { AccessMessage, day, Dialog, Feedback, type ManagementProps, messageOf, money, useRouteTab } from './shared'

type Decision = { orderId: string, status: 'approved' | 'declined' }

export function Approvals({ state, userId, navigate, path, noticeVisit }: ManagementProps) {
  const target = state.orders.find(order => order.id === path.split('/')[1])
  const [tab, setTab] = useRouteTab<'pending' | 'decided'>(path, noticeVisit, target && target.status !== 'pending' ? 'decided' : 'pending')
  const [decision, setDecision] = useState<Decision | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  if (!can(state, userId, 'review')) return <AccessMessage />
  const pending = state.orders.filter(item => item.status === 'pending')
  const decided = state.orders.filter(item => item.history.some(event => event.status === 'approved' || event.status === 'declined'))
  const queue = [...(tab === 'pending' ? pending : decided)].sort((a,b) =>
    Number(b === target) - Number(a === target) || b.createdAt.localeCompare(a.createdAt))
  const selected = state.orders.find(item => item.id === decision?.orderId)
  function open(action: Decision) {
    setNote('')
    setError('')
    setSuccess('')
    setDecision(action)
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!decision || busy) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(userId, { type: 'transition', orderId: decision.orderId, status: decision.status, note: note.trim() })
      setSuccess(decision.orderId + ' ' + decision.status + '. The decision is available to operations.')
      setDecision(null)
    } catch (reason) { setError(messageOf(reason)) }
    finally { setBusy(false) }
  }
  return <div className="mg"><ViewTabs label="Approval queues" selection={tab}>
      <button type="button" className="counted-control" aria-pressed={tab === 'pending'} onClick={() => setTab('pending')}><span>Awaiting review</span> <b><span>{pending.length}</span></b></button>
      <button type="button" className="counted-control" aria-pressed={tab === 'decided'} onClick={() => setTab('decided')}><span>Decision history</span> <b><span>{decided.length}</span></b></button></ViewTabs>
    <header className="mg-page-title"><div><h1>Purchase approvals</h1>
    <p>Review material commitments and return decisions to operations.</p></div></header>
    <Feedback success={success} />
    <div className="mg-panel">
      {queue.length ? <MotionList className="mg-approvals">{queue.map(order => {
        const material = materials.find(item => item.id === order.materialId)
        const supplier = suppliers.find(item => item.id === order.supplierId)
        const owner = state.users.find(user => user.id === order.requestedBy)
        const lastDecision = [...order.history].reverse().find(item => item.status === 'approved' || item.status === 'declined')
        return <article key={order.id} aria-current={order === target || undefined}><div className="mg-review-top"><div>
          <button className="mg-link mg-id" onClick={() => navigate('orders/' + order.id)}>{order.id}</button>
          <h2>{material?.name}</h2><p>{supplier?.name} · {order.quantity.toLocaleString('en-US')} {material?.unit} at {money(order.unitCents, true)}/{material?.unit}</p></div>
          <div className="mg-review-price"><small>Request total</small><strong>{money(order.quantity * order.unitCents, true)}</strong></div></div>
          <div className="mg-review-details"><dl className="mg-review-grid">
            <div><dt>Requester</dt><dd>{owner?.name}</dd></div><div><dt>Submitted</dt><dd>{day(order.createdAt)}</dd></div>
            <div><dt>Lead time</dt><dd>{order.leadDays} days</dd></div><div><dt>Terms</dt><dd>{order.terms}</dd></div>
          </dl></div>
          {order.note && <p className="mg-note"><strong>Purchase note</strong> {order.note}</p>}
          {order.status === 'pending' && order.requestedBy === userId && <p className="mg-note">Another reviewer must decide your request.</p>}
          {order.status === 'pending' && order.requestedBy !== userId ? <div className="mg-actions mg-row-actions"><button className="mg-btn" onClick={() => open({ orderId: order.id, status: 'declined' })}><OrderActionLabel status="declined">Decline</OrderActionLabel></button>
            <button className="mg-btn primary" onClick={() => open({ orderId: order.id, status: 'approved' })}><OrderActionLabel status="approved">Approve</OrderActionLabel></button></div>
            : lastDecision && <div className="mg-decision"><span className={'mg-tag ' + lastDecision.status}>
            {lastDecision.status === 'approved' ? 'Approved' : 'Declined'}</span>
            <span>{state.users.find(item => item.id === lastDecision.actorId)?.name} · {day(lastDecision.at)}{lastDecision.note && ' · ' + lastDecision.note}</span></div>}
        </article>
      })}</MotionList> : <div className="mg-empty"><ClipboardPenLine size={30} /><h2>{tab === 'pending' ? 'Queue is clear' : 'No decisions yet'}</h2>
        <p>{tab === 'pending' ? 'New purchase requests appear here for review.' : 'Approved and declined requests appear here.'}</p></div>}
    </div>
    <OverlayPresence>
      {decision && selected && <Dialog confirmation title={decision.status === 'approved' ? 'Approve purchase request' : 'Decline purchase request'} close={() => setDecision(null)}>
        <p className="mg-description">{selected.id} · {materials.find(item => item.id === selected.materialId)?.name} · {money(selected.unitCents * selected.quantity, true)}</p>
        {selected.status === 'pending' ? <form className="mg-form" onSubmit={submit}><label>
          {decision.status === 'declined' ? 'Reason for decline' : 'Note for operations (optional)'}
          <textarea rows={3} maxLength={240} required={decision.status === 'declined'} value={note} onChange={event => setNote(event.target.value)} /></label>
          <Feedback error={error} /><div className="mg-actions"><button className="mg-btn" type="button" onClick={() => setDecision(null)}>Cancel</button>
            <button className={'mg-btn ' + (decision.status === 'approved' ? 'primary' : 'danger')} disabled={busy || (decision.status === 'declined' && !note.trim())}>
              {busy ? 'Saving…' : decision.status === 'approved' ? 'Confirm approval' : 'Confirm decline'}</button></div></form>
          : <p className="mg-feedback" role="status">This request has already been reviewed.</p>}
      </Dialog>}
    </OverlayPresence>
  </div>
}
