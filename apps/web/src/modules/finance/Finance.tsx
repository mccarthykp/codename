import { Form, AddRow } from '../../design/workflows'
import { Card, DataTable, MetricCard, MetricGrid, PageHeader } from '../../design/patterns'
import { Button, Input, TextArea, StatusBadge } from '../../design/controls'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { SelectControl } from '../../shell/SelectControl'
import { ViewTabs } from '../../shell/ViewTabs'
import { memo, useState, type CSSProperties, type FormEvent } from 'react'
import { CalendarDays, ChartColumnIncreasing, ClipboardPenLine, FileText, Landmark, Wallet } from 'lucide-react'
import { can, getFinance, repository } from '../../core'
import { Dialog, DialogActions } from '../../design/Dialog'
import { AccessMessage, day, Feedback, type ManagementProps, messageOf, formatMoney, money, useRouteTab } from '../../management/shared'

type FinanceData = NonNullable<ReturnType<typeof getFinance>>

function headroom(data: FinanceData, lenderId: string) {
  const lender = data.lenders.find(item => item.id === lenderId)
  if (!lender) return 0
  const requested = data.financing.filter(item => item.lenderId === lenderId)
    .reduce((sum, item) => sum + item.amountCents, 0)
  return Math.max(0, lender.limitCents - lender.balanceCents - requested)
}

function FundingForm({ data, userId, close, submitted }: {
  data: FinanceData
  userId: string
  close: () => void
  submitted: () => void
}) {
  const [lenderId, setLenderId] = useState(() => data.lenders.find(item => headroom(data, item.id) > 0)?.id || '')
  const [amount, setAmount] = useState('')
  const [purpose, setPurpose] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const available = headroom(data, lenderId)
  async function submit(event: FormEvent) {
    event.preventDefault()
    const amountCents = Math.round(Number(amount) * 100)
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > available || !purpose.trim()) {
      setError('Enter an amount within the available limit and describe the purpose.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await repository.execute(userId, { type: 'financing', lenderId, amountCents, purpose: purpose.trim() })
      submitted()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }
  return <Dialog confirmation={false} title="Request financing" close={close}
    description="Record an internal request against a simulated credit facility.">
    <Form onSubmit={submit}>
      <label>Facility<SelectControl value={lenderId} onChange={event => setLenderId(event.target.value)} required>
        {data.lenders.map(item => <option key={item.id} disabled={headroom(data, item.id) <= 0} value={item.id}>{item.name} · {item.facility}</option>)}
      </SelectControl></label>
      <label>Amount (USD)<Input className="money" type="number" step="0.01" min="0.01" max={available / 100} required
        value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00" />
        <small>{money(available, true)} available after pending requests</small></label>
      <label>Purpose<TextArea rows={3} required maxLength={240} value={purpose}
        placeholder="What will the funds cover?" onChange={event => setPurpose(event.target.value)} /></label>
      <Feedback error={error} />
      <DialogActions><Button variant="outline" type="button" onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || available <= 0}>{busy ? 'Saving…' : 'Submit demo request'}</Button></DialogActions>
    </Form>
  </Dialog>
}

function Revenue({ data }: { data: FinanceData }) {
  const max = Math.max(...data.revenueByMonth.map(item => item.amountCents), 1)
  return <Card className="mg-panel mg-revenue"><div className="mg-section-title"><div>
    <h2>Monthly revenue</h2><p>Recognized revenue by reporting period</p></div></div>
    <div className="mg-bars" role="list" aria-label="Revenue by month">
      {data.revenueByMonth.map((item, i) => <div role="listitem" className="mg-bar-group" key={item.month}
        aria-label={item.month + ' revenue ' + formatMoney(item.amountCents, true)}>
        <div className="mg-bar-track"><div className={'mg-bar ' + (i === data.revenueByMonth.length - 1 ? 'latest' : '')}
          style={{ '--revenue-share': (item.amountCents / max * 100) + '%' } as CSSProperties}>{money(item.amountCents)}</div></div>
        <span className="mg-month">{item.month}</span></div>)}
    </div></Card>
}

const FinanceHeader = memo(function FinanceHeader({asOf}: {asOf: string}) {
  return <>
    <PageHeader className="mg-page-title" title="Overview" description="Financial position, receivables, and credit facilities."/>
    <div className="mg-caption"><CalendarDays size={15} /><span className="icon-label">Demo financials as of {day(asOf)}</span></div>
  </>
})

const InvoicesPanel = memo(function InvoicesPanel({data, hidden}: {data: FinanceData; hidden: boolean}) {
  return <Card hidden={hidden} className="mg-panel"><div className="mg-section-title mg-padding"><div><h2>Outstanding invoices</h2><p>Customer balances awaiting collection</p></div></div>
    <DataTable label="Outstanding invoices" className="mg-scroll" rows={data.invoices} rowId={invoice => invoice.id}
      columns={[
        {heading:'Invoice', kind:'identifier', cell:invoice => invoice.id},
        {heading:'Customer', cell:invoice => <span className="mg-cell-copy">{invoice.customer}</span>},
        {heading:'Due date', compactLabel:'Due', cell:invoice => <span className="mg-cell-copy">{day(invoice.due)}</span>},
        {heading:'Status', kind:'status', cell:invoice => invoice.due.slice(0,10) < data.asOf.slice(0,10)
          ? <StatusBadge tone="warning">Past due</StatusBadge> : <StatusBadge tone="info">Open</StatusBadge>},
        {heading:'Balance', kind:'number', cell:invoice => money(invoice.amountCents, true)},
      ]}/></Card>
})

const LendersPanel = memo(function LendersPanel({data, hidden}: {data: FinanceData; hidden: boolean}) {
  return <Card hidden={hidden} className="mg-panel"><div className="mg-section-title mg-padding"><div><h2>Lenders &amp; debt</h2><p>Balances, servicing contacts, and repayment terms</p></div></div>
    <div className="mg-lenders">{data.lenders.map(lender => <article key={lender.id}><div className="mg-lender-title"><span className="mg-icon"><Landmark size={19} /></span>
      <div><h3>{lender.name}</h3><p>{lender.facility}</p></div></div>
      <dl className="mg-dl"><div><dt>Debt balance</dt><dd>{money(lender.balanceCents, true, 'debt')}</dd></div><div><dt>Facility limit</dt><dd>{money(lender.limitCents)}</dd></div>
      <div><dt>APR</dt><dd>{(lender.aprBps / 100).toFixed(2)}%</dd></div><div><dt>Payment terms</dt><dd>{lender.terms}</dd></div>
      <div><dt>Next payment</dt><dd>{day(lender.nextDue)}</dd></div><div><dt>Contact</dt><dd>{lender.contact}<small>{lender.email}</small></dd></div></dl></article>)}</div></Card>
})

const RequestsPanel = memo(function RequestsPanel({data, hidden, users, requestId, canFund, setFunding}: {
  data: FinanceData
  hidden: boolean
  users: ManagementProps['state']['users']
  requestId?: string
  canFund: boolean
  setFunding: (funding: boolean) => void
}) {
  return <Card hidden={hidden} className="mg-panel"><div className="mg-section-title mg-padding"><div><h2>Financing requests</h2><p>Internal requests recorded in this demo workspace</p></div></div>
    {data.financing.length > 0 && <DataTable className="mg-scroll" label="Financing requests"
      rows={[...data.financing].sort((a,b) => Number(b.id === requestId) - Number(a.id === requestId))}
      rowId={item => item.id} currentId={requestId}
      columns={[
        {heading:'Request', kind:'identifier', cell:item => item.requestNumber ?? item.id},
        {heading:'Lender / purpose', cell:item => <span className="mg-cell-copy">
          {data.lenders.find(lender => lender.id === item.lenderId)?.name}<small>{item.purpose}</small></span>},
        {heading:'Submitted by', compactLabel:'By', cell:item => <span className="mg-cell-copy">
          {users.find(user => user.id === item.requestedBy)?.name}<small>{day(item.createdAt)}</small></span>},
        {heading:'Status', kind:'status', cell:() => <StatusBadge tone="warning">Requested</StatusBadge>},
        {heading:'Amount', kind:'number', cell:item => money(item.amountCents, true)},
      ]}/>}
    {!canFund && !data.financing.length && <p className="mg-inline-empty">No financing requests yet.</p>}
    {canFund && <AddRow label="Request financing" onClick={() => setFunding(true)}/>}
  </Card>
})

export function Finance({ state, userId, navigate, path, noticeVisit }: ManagementProps) {
  const [, section, requestId] = path.split('/')
  const [view, setView] = useRouteTab<string>(path, noticeVisit, section === 'financing' ? 'Financing' : 'Overview')
  const [funding, setFunding] = useState(false)
  const [success, setSuccess] = useState('')
  const now = Date.now()
  const allowed = can(state, userId, 'finance', now)
  const data = allowed ? getFinance(state, userId, now) : null
  if (!data) return <AccessMessage />
  const pending = state.orders.filter(item => item.status === 'pending')
  const openInvoices = data.invoices.reduce((sum, item) => sum + item.amountCents, 0)
  const debt = data.lenders.reduce((sum, item) => sum + item.balanceCents, 0)
  const canFund = can(state, userId, 'funding')
  const cards = [
    { label: 'Working capital', value: data.workingCapitalCents, icon: Wallet, detail: 'Current assets less liabilities' },
    { label: 'Reported revenue', value: data.revenueCents, icon: ChartColumnIncreasing, detail: 'Six closed months · Jun–Nov' },
    { label: 'Outstanding invoices', value: openInvoices, icon: FileText, detail: data.invoices.length + ' open customer invoices' },
    { label: 'Current debt', value: debt, kind: 'debt' as const, icon: Landmark, detail: data.lenders.length + ' lender facilities' },
  ]
  return <div className="mg">
    <ViewTabs label="Financial views" selection={view} onSelect={setView}
      options={['Overview', 'Invoices', 'Lenders', 'Financing']}/>
    <FinanceHeader asOf={data.asOf}/>
    <Feedback success={success} />
    {view === 'Overview' && <><MetricGrid className="mg-metrics">
      {cards.map(({label, value, kind, detail, icon}) => <MetricCard key={label} className="mg-panel mg-metric"
        label={label} icon={icon} detail={detail} value={money(value, false, kind)}/>)}
    </MetricGrid>
    {can(state, userId, 'review') && pending.length > 0 && <div className="mg-review-callout">
      <ClipboardPenLine aria-hidden="true" /><span><strong>{pending.length} purchase {pending.length === 1 ? 'request awaits' : 'requests await'} review</strong>
      <small>Operations can issue a purchase order after approval.</small></span>
      <Button variant="outline" onClick={() => navigate('approvals')}>Review requests</Button></div>}
    <div className="mg-split"><Revenue data={data} />
      <Card className="mg-panel mg-padding"><div className="mg-section-title"><div><h2>Working capital</h2><p>Short-term financial position</p></div></div>
        <dl className="mg-dl mg-capital"><div><dt>Current assets</dt><dd>{money(data.currentAssetsCents)}</dd></div>
          <div><dt>Current liabilities</dt><dd>{money(data.currentLiabilitiesCents, false, 'debt')}</dd></div>
          <div className="mg-total"><dt>Net working capital</dt><dd>{money(data.workingCapitalCents)}</dd></div></dl></Card></div></>}
    <InvoicesPanel data={data} hidden={view !== 'Overview' && view !== 'Invoices'}/>
    <LendersPanel data={data} hidden={view !== 'Overview' && view !== 'Lenders'}/>
    <RequestsPanel data={data} hidden={view !== 'Overview' && view !== 'Financing'}
      users={state.users} requestId={requestId} canFund={canFund} setFunding={setFunding}/>
    <OverlayPresence>
      {funding && canFund && <FundingForm userId={userId} data={data} close={() => setFunding(false)}
        submitted={() => { setFunding(false); setSuccess('Financing request recorded in this workspace.') }} />}
    </OverlayPresence>
  </div>
}
