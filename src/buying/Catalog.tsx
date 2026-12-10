import { useMemo, useState } from 'react'
import { Boxes, ClipboardList, Factory, Search, SlidersHorizontal, X } from 'lucide-react'
import { materials, quotes, suppliers } from '../core'
import { currency, family, materialImage, type BuyingProps } from './shared'

const families = ['All materials', 'Carbon steel', 'Aluminum', 'Stainless steel']

export function Catalog({ state, navigate }: BuyingProps) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState(families[0])
  const results = useMemo(() => {
    const query = search.trim().toLowerCase()
    return materials.filter(material =>
      (category === families[0] || category === family(material))
      && [material.name, material.grade, material.spec, material.form, material.sku, family(material)]
        .join(' ').toLowerCase().includes(query))
  }, [category, search])
  const pending = state.orders.filter(order => order.status === 'pending').length
  return <div className="buy-page">
    <header className="buy-page-head">
      <h1>Material sourcing</h1>
      <p>Compare sample quotes from real U.S. suppliers and request materials for production.</p>
    </header>
    <div className="buy-stats">
      {[{ Icon: Boxes, label: 'Catalog materials', count: materials.length, tint: 'green' },
        { Icon: Factory, label: 'US suppliers', count: suppliers.length, tint: 'blue' },
        { Icon: ClipboardList, label: 'Awaiting approval', count: pending, tint: 'amber' }].map(({ Icon, label, count, tint }) =>
        <div className="buy-stat" key={label}><span className={`buy-stat-icon ${tint}`}><Icon size={24} strokeWidth={1.65}/></span>
          <div><span className="buy-stat-label">{label}</span><strong>{count}</strong></div>
        </div>)}
    </div>
    <section aria-labelledby="catalog-title" className="buy-catalog">
      <div className="buy-section-head"><h2 id="catalog-title">Material catalog</h2>
        <label className="buy-search"><Search size={17}/><input value={search} onChange={event => setSearch(event.target.value)}
          aria-label="Search materials" placeholder="Search materials…"/>
          {search && <button aria-label="Clear material search" onClick={() => setSearch('')}><X size={15}/></button>}
        </label>
      </div>
      <div className="buy-categories" aria-label="Material family">{families.map(name =>
        <button key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}</div>
      <div className="buy-grid">
        {results.map(material => {
          const offers = quotes.filter(quote => quote.materialId === material.id)
          const best = Math.min(...offers.map(quote => quote.unitCents))
          const supplierCount = new Set(offers.map(quote => quote.supplierId)).size
          const path = `catalog/${material.id}`
          return <article className="buy-card" key={material.id}>
            <div className="buy-photo"><img src={materialImage(material)} alt={material.name} loading="lazy"/>
              <span className="buy-form-tag">{material.form}</span></div>
            <div className="buy-card-body">
              <span className="buy-grade">{material.grade} <span>·</span> {family(material)}</span>
              <h3><a href={`#${path}`} onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                navigate(path)
              }}>{material.name}</a></h3>
              <p className="buy-spec">{material.spec}</p>
              <div className="buy-card-price"><div><small>From </small><strong>{currency(best)}</strong><small> / {material.unit}</small></div>
                <span>{supplierCount} suppliers</span></div>
              <button className="buy-compare" onClick={() => navigate(path)}><SlidersHorizontal size={15}/>Compare quotes</button>
            </div>
          </article>
        })}
      </div>
      {!results.length && <div className="buy-empty"><Search/><h3>No matching materials</h3>
        <button className="buy-secondary" onClick={() => { setSearch(''); setCategory(families[0]) }}>Clear filters</button></div>}
    </section>
  </div>
}
