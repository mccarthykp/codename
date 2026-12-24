import { features } from '../../core/features'
import { ApprovalPanel, Form } from '../../design/workflows'
import { Card, PageHeader } from '../../design/patterns'
import { Button, TextArea, StatusBadge } from '../../design/controls'
import { MotionList } from '../../shell/MotionList'
import { OrderActionLabel } from '../../shell/OrderActionLabel'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { ViewTabs } from '../../shell/ViewTabs'
import { memo, useCallback, useMemo, useState, type FormEvent } from 'react'
import { ClipboardPenLine } from 'lucide-react'
import { can, materials, repository, suppliers, type Order, type User } from '../../core'
import { Dialog, DialogActions } from '../../design/Dialog'
import { AccessMessage, day, Feedback, type ManagementProps, messageOf, money, useRouteTab } from '../../management/shared'

type Decision = { orderId: string, status: 'approved' | 'declined' }

const ApprovalRow = memo(function ApprovalRow({order, current, users, userId, navigate, open}: {
  order: Order
  current: boolean
  users: User[]
  userId: string
  navigate: ManagementProps['navigate']
  open: (action: Decision) => void
}) {
  const material = materials.find(item => item.id === order.materialId)
  const supplier = suppliers.find(item => item.id === order.supplierId)
  const owner = users.find(user => user.id === order.requestedBy)
  const lastDecision = [...order.history].reverse().find(item => item.status === 'approved' || item.status === 'declined')
  return <ApprovalPanel current={current} summary={<><div>
    {features.procurement ? <button className="mg-link mg-id" onClick={() => navigate('orders/' + order.id)}>{order.requestNumber ?? order.id}</button> : <span className="mg-id">{order.requestNumber ?? order.id}</span>}
    <h2>{material?.name}</h2><p>{supplier?.name} · {order.quantity.toLocaleString('en-US')} {material?.unit} at {money(order.unitCents, true)}/{material?.unit}</p></div>
    <div className="mg-review-price"><small>Request total</small><strong>{money(order.quantity * order.unitCents, true)}</strong></div>
    </>} fields={[
      {label: 'Requester', value: owner?.name}, {label: 'Submitted', value: day(order.createdAt)},
      {label: 'Lead time', value: `${order.leadDays} days`}, {label: 'Terms', value: order.terms},
    ]}>
    {order.note && <p className="mg-note"><strong>Purchase note</strong> {order.note}</p>}
    {order.status === 'pending' && order.requestedBy === userId && <p className="mg-note">Another reviewer must decide your request.</p>}
    {order.status === 'pending' && order.requestedBy !== userId ? <div className="mg-actions mg-row-actions"><Button variant="outline" onClick={() => open({ orderId: order.id, status: 'declined' })}><OrderActionLabel status="declined">Decline</OrderActionLabel></Button>
      <Button variant="primary" onClick={() => open({ orderId: order.id, status: 'approved' })}><OrderActionLabel status="approved">Approve</OrderActionLabel></Button></div>
      : lastDecision && <div className="mg-decision"><StatusBadge tone={lastDecision.status === 'approved' ? 'success' : 'danger'}>
      {lastDecision.status === 'approved' ? 'Approved' : 'Declined'}</StatusBadge>
      <span>{users.find(item => item.id === lastDecision.actorId)?.name} · {day(lastDecision.at)}{lastDecision.note && ' · ' + lastDecision.note}</span></div>}
  </ApprovalPanel>
})

export function Approvals({ state, userId, navigate, path, noticeVisit }: ManagementProps) {
  const targetId = path.split('/')[1]
  const target = state.orders.find(order => order.id === targetId)
  const [tab, setTab] = useRouteTab<'pending' | 'decided'>(path, noticeVisit, target && target.status !== 'pending' ? 'decided' : 'pending')
  const [decision, setDecision] = useState<Decision | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const {pending, decided, queue} = useMemo(() => {
    const pending = state.orders.filter(item => item.status === 'pending')
    const decided = state.orders.filter(item => item.history.some(event => event.status === 'approved' || event.status === 'declined'))
    const queue = (tab === 'pending' ? pending : decided).sort((a,b) =>
      Number(b === target) - Number(a === target) || b.createdAt.localeCompare(a.createdAt))
    return {pending, decided, queue}
  }, [state.orders, tab, target])
  const selected = state.orders.find(item => item.id === decision?.orderId)
  const open = useCallback((action: Decision) => {
    setNote('')
    setError('')
    setSuccess('')
    setDecision(action)
  }, [])
  if (!can(state, userId, 'review')) return <AccessMessage />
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
  return <div className="mg">
    <ViewTabs label="Approval queues" selection={tab} onSelect={setTab} options={[
      {value: 'pending', label: 'Awaiting review', count: pending.length},
      {value: 'decided', label: 'Decision history', count: decided.length},
    ]}/>
    <PageHeader className="mg-page-title" title="Purchase approvals"
      description="Review material commitments and return decisions to operations."/>
    <Feedback success={success} />
    <Card as="div" className="mg-panel">
      {queue.length ? <MotionList className="mg-approvals">{queue.map(order =>
        <ApprovalRow key={order.id} order={order} current={order === target} users={state.users}
          userId={userId} navigate={navigate} open={open}/>
      )}</MotionList> : <div className="mg-empty"><ClipboardPenLine size={30} /><h2>{tab === 'pending' ? 'Queue is clear' : 'No decisions yet'}</h2>
        <p>{tab === 'pending' ? 'New purchase requests appear here for review.' : 'Approved and declined requests appear here.'}</p></div>}
    </Card>
    <OverlayPresence>
      {decision && selected && <Dialog confirmation title={decision.status === 'approved' ? 'Approve purchase request' : 'Decline purchase request'} close={() => setDecision(null)}
        description={<>{selected.requestNumber ?? selected.id} · {materials.find(item => item.id === selected.materialId)?.name} · {money(selected.unitCents * selected.quantity, true)}</>}>
        {selected.status === 'pending' ? <Form onSubmit={submit}><label>
          {decision.status === 'declined' ? 'Reason for decline' : 'Note for operations (optional)'}
          <TextArea rows={3} maxLength={240} required={decision.status === 'declined'} value={note} onChange={event => setNote(event.target.value)} /></label>
          <Feedback error={error} /><DialogActions><Button variant="outline" type="button" onClick={() => setDecision(null)}>Cancel</Button>
            <Button type="submit" variant={decision.status === 'approved' ? 'primary' : 'destructive'} disabled={busy || (decision.status === 'declined' && !note.trim())}>
              {busy ? 'Saving…' : decision.status === 'approved' ? 'Confirm approval' : 'Confirm decline'}</Button></DialogActions></Form>
          : <p className="mg-feedback" role="status">This request has already been reviewed.</p>}
      </Dialog>}
    </OverlayPresence>
  </div>
}
