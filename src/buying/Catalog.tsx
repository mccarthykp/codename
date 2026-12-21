import { useTouchPress } from '../design/useTouchPress'
import { Card } from '../design/patterns'
import { Button, SearchField, Tag } from '../design/controls'
import { useShortcut } from '../shell/KeyBindings'
import { ViewTabs } from '../shell/ViewTabs'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import { materials, quotes, suppliers, type Material } from '../core'
import { currency, family, materialImage, type BuyingProps } from './shared'

const families = ['All materials', 'Carbon steel', 'Aluminum', 'Stainless steel']

const MaterialCard = memo(function MaterialCard({material}: {material: Material}) {
  const press = useTouchPress()
  const offers = quotes.filter(quote => quote.materialId === material.id)
  const best = Math.min(...offers.map(quote => quote.unitCents))
  const supplierCount = new Set(offers.map(quote => quote.supplierId)).size
  const path = `catalog/${material.id}`
  return <Card as="article" className="buy-card" {...press}>
    <div className="buy-photo"><img src={materialImage(material)} alt={material.name} loading="lazy"/>
      <Tag className="buy-form-tag">{material.form}</Tag></div>
    <div className="flex flex-1 flex-col p-panel-inset">
      <div className="buy-card-copy">
        <span className="buy-grade">{material.grade} <span>·</span> {family(material)}</span>
        <h3>{material.name}</h3>
        <p className="buy-spec">{material.spec}</p>
      </div>
      <div className="buy-card-price"><div><small>From </small><strong>{currency(best)}</strong><small> / {material.unit}</small></div>
        <span>{supplierCount} suppliers</span></div>
      <a className="buy-compare ui-stretched-action" href={'#' + path} aria-label={'Compare quotes for ' + material.name}>
        <span>Compare quotes</span><ArrowUpRight size={16} aria-hidden="true"/>
      </a>
    </div>
  </Card>
})

const CatalogHeader = memo(function CatalogHeader({pending}: {pending: number}) {
  return <Card as="header" className="sourcing-header">
    <div className="sourcing-intro">
      <h1>Material sourcing</h1>
      <p>Compare sample quotes from U.S. suppliers and request materials for production.</p>
    </div>
    <div className="stock-drawing" aria-hidden="true">
      <div className="stock-stack"><i/><i/><i/></div>
    </div>
    <dl className="sourcing-metrics">
      {[{ label: 'Catalog materials', value: materials.length }, { label: 'U.S. suppliers', value: suppliers.length },
        { label: 'Awaiting approval', value: pending }].map(({ label, value }) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  </Card>
})

const MaterialTabs = memo(function MaterialTabs({category, setCategory}: {category: string; setCategory: (category: string) => void}) {
  return <ViewTabs label="Material family" selection={category} options={families} onSelect={setCategory}/>
})

export function Catalog({ state }: BuyingProps) {
  const searchKey = useShortcut('search')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState(families[0])
  const results = useMemo(() => {
    const query = search.trim().toLowerCase()
    return materials.filter(material =>
      (category === families[0] || category === family(material))
      && [material.name, material.grade, material.spec, material.form, material.sku, family(material)]
        .join(' ').toLowerCase().includes(query))
  }, [category, search])
  const grid = useRef<HTMLDivElement>(null)
  // Filter directly into the final CSS grid. If the desktop panes are already
  // resizing, keep the new cards out of view until the last reversal finishes.
  useLayoutEffect(() => {
    const node = grid.current!
    const body = node.closest('.work-body')
    let cancelled = false
    function reveal() {
      if (cancelled) return
      const resizing = body?.getAnimations?.().filter(item => item.playState !== 'finished')
      if (!resizing?.length) {
        node.style.visibility = ''
        return
      }
      node.style.visibility = 'hidden'
      void Promise.allSettled(resizing.map(animation => animation.finished)).then(reveal)
    }
    reveal()
    return () => { cancelled = true }
  }, [results])
  const pending = state.orders.filter(order => order.status === 'pending').length
  return <div className="buy-page">
    <MaterialTabs category={category} setCategory={setCategory}/>
    <CatalogHeader pending={pending}/>
    <section aria-labelledby="catalog-title" className="buy-catalog min-w-0">
      <div className="buy-section-head"><h2 id="catalog-title">Material catalog</h2>
        <SearchField className="buy-search" value={search} onValueChange={setSearch}
          aria-keyshortcuts={searchKey} aria-label="Search materials" placeholder="Search materials…"
          clearLabel="Clear material search"/>
      </div>

      <div ref={grid} className="buy-grid content-start">
        {results.map(material => <MaterialCard key={material.id} material={material}/>)}
      </div>
      {!results.length && <div className="buy-empty"><Search/><h3>No matching materials</h3>
        <Button variant="outline" onClick={() => { setSearch(''); setCategory(families[0]) }}>Clear filters</Button></div>}
    </section>
  </div>
}
