import { MotionList } from '../shell/MotionList'
import { OverlayPresence } from '../shell/OverlayPresence'
import { SelectControl } from '../shell/SelectControl'
import { useState, type FormEvent } from 'react'
import { ChevronLeft, Clock3, MapPin, Star } from 'lucide-react'
import { can, quotes, repository, suppliers, type Material, type Quote } from '../core'
import { currency, family, materialImage, Modal, number, type BuyingProps } from './shared'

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
  async function changePreferred(quote: Quote) {
    setBusy(true)
    setError('')
    try {
      await repository.execute(userId, { type: 'prefer', supplierId: quote.supplierId, preferred: !preferred(quote) })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save supplier preference.')
    } finally { setBusy(false) }
  }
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
    <div><button className="buy-back" onClick={() => navigate('catalog')}><ChevronLeft size={16}/><span className="icon-label">Material catalog</span></button></div>
    <div className="buy-detail-hero">
      <div className="buy-hero-info"><span className="buy-grade">{family(material)} <span>·</span> {material.grade}</span>
        <h1>{material.name}</h1><p>{material.spec}</p>
        <div className="buy-sku">{material.sku}</div>
      </div><img src={materialImage(material)} alt={material.name}/>
    </div>
    <section className="buy-panel" aria-labelledby="quotes-title">
      <div className="buy-panel-head"><h2 id="quotes-title">Supplier quotes</h2><small>Illustrative prices and lead times</small></div>
      <div className="buy-controls">
        <label>Quantity ({material.unit})<input type="number" min="1" max="1000000" step="1" value={quantityText}
          onChange={event => setQuantity(event.target.value)} aria-invalid={!validQty}/></label>
        <label>Sort by<SelectControl value={sort} onChange={event => setSort(event.target.value)}>
          <option value="price">Lowest unit price</option><option value="lead">Shortest lead time</option>
          <option value="preferred">Preferred first</option></SelectControl></label>
        <label>Lead time<SelectControl aria-label="Lead time" value={lead} onChange={event => setLead(event.target.value)}>
          <option value="">Any lead time</option><option value="3">Up to 3 days</option><option value="5">Up to 5 days</option>
          <option value="10">Up to 10 days</option></SelectControl></label>
        <label className="buy-check">Preferred only<input type="checkbox" checked={onlyPreferred} onChange={event => setOnlyPreferred(event.target.checked)}/></label>
      </div>
      {!validQty && <p className="buy-hint" role="alert">Enter a whole quantity between 1 and 1,000,000 {material.unit}.</p>}
      {error && !selected && <p className="buy-error" role="alert">{error}</p>}
      <MotionList className="buy-quote-list">{matches.map(quote => {
        const supplier = suppliers.find(entry => entry.id === quote.supplierId)!
        const minimumMet = validQty && quantity >= quote.minQty
        const isPreferred = preferred(quote)
        return <article className="buy-quote" key={quote.id}>
          <div className="buy-quote-supplier">
            <div className="buy-supplier-name"><h3>{supplier.name}</h3>
              {allowed ? <button className={`buy-star ${isPreferred ? 'is-preferred' : ''}`} aria-pressed={isPreferred}
                data-tooltip="right" data-tooltip-label={isPreferred ? 'Remove preferred supplier' : 'Make preferred supplier'}
                aria-label={`${isPreferred ? 'Remove' : 'Add'} ${supplier.name} ${isPreferred ? 'from' : 'to'} preferred suppliers`}
                disabled={busy} onClick={() => void changePreferred(quote)}><Star size={16} fill={isPreferred ? 'currentColor' : 'none'}/></button>
                : isPreferred && <Star className="is-preferred" size={15} fill="currentColor" aria-label="Preferred"/>}
            </div><span className="buy-location"><MapPin size={13}/><span className="icon-label">{supplier.location}</span></span>
          </div>
          <div className="buy-quote-cell"><small>Unit price</small><strong>{currency(quote.unitCents)} <small>/ {material.unit}</small></strong></div>
          <div className="buy-quote-cell"><small>Lead time</small><strong><Clock3 size={14}/><span className="icon-label">{quote.leadDays} days</span></strong></div>
          <div className="buy-quote-cell"><small>Purchase total</small><strong>{minimumMet ? currency(quote.unitCents * quantity) : '—'}</strong></div>
          <div className="buy-quote-action">{allowed && <button className="buy-secondary" disabled={!minimumMet || busy}
            onClick={() => { setSelected(quote); setNote(''); setError('') }}>Request purchase</button>}
            <small className={validQty && !minimumMet ? 'buy-min-alert' : ''}>Min. {number(quote.minQty)} {material.unit} · {quote.terms}</small></div>
        </article>
      })}</MotionList>
      {!matches.length && <div className="buy-empty"><h3>No matching suppliers</h3>
        <button className="buy-secondary" onClick={() => { setOnlyPreferred(false); setLead('') }}>Clear supplier filters</button></div>}
    </section>
    <OverlayPresence>
      {selected && <Modal title="Review purchase request" dismiss={() => { if (!busy) setSelected(undefined) }}>
        <form onSubmit={submit}>
          <p className="buy-intro">Send this material request to finance for approval.</p>
          <dl className="buy-facts">
            <dt>Material</dt><dd>{material.name}</dd>
            <dt>Supplier</dt><dd>{suppliers.find(entry => entry.id === selected.supplierId)?.name}</dd>
            <dt>Quantity</dt><dd>{number(quantity)} {material.unit}</dd>
            <dt>Unit price</dt><dd>{currency(selected.unitCents)} / {material.unit}</dd>
            <dt>Lead time</dt><dd>{selected.leadDays} days</dd>
            <dt>Payment terms</dt><dd>{selected.terms}</dd>
            <dt>Request total</dt><dd><strong>{currency(quantity * selected.unitCents)}</strong></dd>
          </dl>
          <label className="buy-field">Request note (optional)<textarea rows={3} maxLength={240} value={note}
            onChange={event => setNote(event.target.value)} placeholder="Job number or production need"/></label>
          {error && <p className="buy-error" role="alert">{error}</p>}
          <div className="buy-actions"><button type="button" className="buy-secondary" disabled={busy} onClick={() => setSelected(undefined)}>Cancel</button>
            <button type="submit" className="buy-primary" disabled={busy || !allowed}>{busy ? 'Submitting…' : 'Submit for approval'}</button></div>
        </form>
      </Modal>}
    </OverlayPresence>
  </div>
}
