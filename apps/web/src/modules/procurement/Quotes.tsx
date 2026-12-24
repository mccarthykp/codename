import { FilterBar, Form, RecordDetail } from '../../design/workflows'
import { Dialog, DialogActions } from '../../design/Dialog'
import { Card } from '../../design/patterns'
import { BackButton, Button, Input, TextArea } from '../../design/controls'
import { MotionList } from '../../shell/MotionList'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { SelectControl } from '../../shell/SelectControl'
import { memo, useCallback, useState, type FormEvent } from 'react'
import { Clock3, MapPin } from 'lucide-react'
import { PreferredFilter, SupplierStar } from './SupplierStar'
import { can, quotes, repository, suppliers, type Material, type Quote } from '../../core'
import { currency, family, materialImage, number, type BuyingProps } from './shared'

const QuoteRow = memo(function QuoteRow({quote, material, quantity, validQty, allowed, isPreferred, busy, changePreferred, select}: {
  quote: Quote
  material: Material
  quantity: number
  validQty: boolean
  allowed: boolean
  isPreferred: boolean
  busy: boolean
  changePreferred: (quote: Quote, preferred: boolean) => void
  select: (quote: Quote) => void
}) {
  const supplier = suppliers.find(entry => entry.id === quote.supplierId)!
  const minimumMet = validQty && quantity >= quote.minQty
  return <article className="buy-quote">
    <div className="buy-quote-supplier">
      <div className="buy-supplier-name"><h3>{supplier.name}</h3>
        <SupplierStar name={supplier.name} preferred={isPreferred} disabled={busy}
          onToggle={allowed ? () => changePreferred(quote, !isPreferred) : undefined} />
      </div><span className="buy-location"><MapPin size={13}/><span className="icon-label">{supplier.location}</span></span>
    </div>
    <div className="buy-quote-cell"><small>Unit price</small><strong>{currency(quote.unitCents)} <small>/ {material.unit}</small></strong></div>
    <div className="buy-quote-cell"><small>Lead time</small><strong><Clock3 size={14}/><span className="icon-label">{quote.leadDays} days</span></strong></div>
    <div className="buy-quote-cell"><small>Purchase total</small><strong>{minimumMet ? currency(quote.unitCents * quantity) : '—'}</strong></div>
    <div className="buy-quote-action">{allowed && <Button variant="outline" disabled={!minimumMet || busy}
      onClick={() => select(quote)}>Request purchase</Button>}
      <small className={validQty && !minimumMet ? 'buy-min-alert' : ''}>Min. {number(quote.minQty)} {material.unit} · {quote.terms}</small></div>
  </article>
})

export function Quotes({ material, state, userId, navigate }: BuyingProps & { material: Material }) {
  const offers = quotes.filter(quote => quote.materialId === material.id)
  const [quantityText, setQuantity] = useState('1000')
  const [sort, setSort] = useState('price')
  const [lead, setLead] = useState('')
  const [onlyPreferred, setOnlyPreferred] = useState(false)
  const [selected, setSelected] = useState<Quote>()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const quantity = Number(quantityText)
  const validQty = Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 1_000_000
  const allowed = can(state, userId, 'request')
  const preferred = (quote: Quote) => state.preferred.includes(quote.supplierId)
  const matches = offers.filter(quote => (!onlyPreferred || preferred(quote)) && (!lead || quote.leadDays <= Number(lead)))
    .sort((a, b) => {
      if (sort === 'preferred' && preferred(a) !== preferred(b)) return Number(preferred(b)) - Number(preferred(a))
      if (sort === 'lead' && a.leadDays !== b.leadDays) return a.leadDays - b.leadDays
      return a.unitCents - b.unitCents || a.leadDays - b.leadDays
    })
  const changePreferred = useCallback(async (quote: Quote, preferred: boolean) => {
    setBusy(true)
    setError('')
    try {
      await repository.execute(userId, { type: 'prefer', supplierId: quote.supplierId, preferred })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save supplier preference.')
    } finally { setBusy(false) }
  }, [userId])
  const selectQuote = useCallback((quote: Quote) => {
    setSelected(quote)
    setNote('')
    setError('')
  }, [])
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!selected || !validQty || busy) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(userId, { type: 'request', quoteId: selected.id, quantity, note: note.trim() })
      setSelected(undefined)
      navigate('orders')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to submit the request.')
    } finally { setBusy(false) }
  }
  return <div className="buy-page">
    <div><BackButton className="buy-back" onClick={() => navigate('catalog')}>Material catalog</BackButton></div>
    <div className="buy-detail-hero">
      <div className="buy-hero-info"><span className="buy-grade">{family(material)} <span>·</span> {material.grade}</span>
        <h1>{material.name}</h1><p>{material.spec}</p>
        <div className="buy-sku">{material.sku}</div>
      </div><img src={materialImage(material)} width={512} height={512} alt={material.name}/>
    </div>
    <Card className="buy-panel" aria-labelledby="quotes-title">
      <div className="buy-panel-head"><h2 id="quotes-title">Supplier quotes</h2><small>Illustrative prices and lead times</small></div>
      <FilterBar label="Compare quotes" className="buy-controls">
        <label>Quantity ({material.unit})<Input type="number" min="1" max="1000000" step="1" value={quantityText}
          onChange={event => setQuantity(event.target.value)} aria-invalid={!validQty}/></label>
        <label>Sort by<SelectControl value={sort} onChange={event => setSort(event.target.value)}>
          <option value="price">Lowest unit price</option><option value="lead">Shortest lead time</option>
          <option value="preferred">Preferred first</option></SelectControl></label>
        <label>Lead time<SelectControl aria-label="Lead time" value={lead} onChange={event => setLead(event.target.value)}>
          <option value="">Any lead time</option><option value="3">Up to 3 days</option><option value="5">Up to 5 days</option>
          <option value="10">Up to 10 days</option></SelectControl></label>
        <PreferredFilter active={onlyPreferred} onChange={setOnlyPreferred} />
      </FilterBar>
      {!validQty && <p className="buy-hint" role="alert">Enter a whole quantity between 1 and 1,000,000 {material.unit}.</p>}
      {error && !selected && <p className="buy-error" role="alert">{error}</p>}
      <MotionList className="buy-quote-list">{matches.map(quote =>
        <QuoteRow key={quote.id} quote={quote} material={material} quantity={quantity} validQty={validQty}
          allowed={allowed} isPreferred={preferred(quote)} busy={busy} changePreferred={changePreferred} select={selectQuote}/>
      )}</MotionList>
      {!matches.length && <div className="buy-empty"><h3>No matching suppliers</h3>
        <Button variant="outline" onClick={() => { setOnlyPreferred(false); setLead('') }}>Clear supplier filters</Button></div>}
    </Card>
    <OverlayPresence>
      {selected && <Dialog confirmation title="Review purchase request" close={() => { if (!busy) setSelected(undefined) }}
        description="Send this material request to finance for approval.">
        <Form onSubmit={submit}>
          <RecordDetail fields={[
            {label: 'Material', value: material.name},
            {label: 'Supplier', value: suppliers.find(entry => entry.id === selected.supplierId)?.name},
            {label: 'Quantity', value: <>{number(quantity)} {material.unit}</>},
            {label: 'Unit price', value: <>{currency(selected.unitCents)} / {material.unit}</>},
            {label: 'Lead time', value: <>{selected.leadDays} days</>},
            {label: 'Payment terms', value: selected.terms},
            {label: 'Request total', value: <><strong>{currency(quantity * selected.unitCents)}</strong></>},
          ]}/>
          <label>Request note (optional)<TextArea rows={3} maxLength={240} value={note}
            onChange={event => setNote(event.target.value)} placeholder="Job number or production need"/></label>
          {error && <p className="buy-error" role="alert">{error}</p>}
          <DialogActions><Button type="button" variant="outline" disabled={busy} onClick={() => setSelected(undefined)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy || !allowed}>{busy ? 'Submitting…' : 'Submit for approval'}</Button></DialogActions>
        </Form>
      </Dialog>}
    </OverlayPresence>
  </div>
}
