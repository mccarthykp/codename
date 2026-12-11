import { useState } from 'react'
import { MapPin, Star, ExternalLink } from 'lucide-react'
import { suppliers, materials, quotes, repository, can } from '../core'
import type { State } from '../core'

export function Directory({ state, userId, navigate }: { state: State, userId: string, navigate: (path: string) => void }) {
  const [onlyPreferred, filter] = useState(false)
  const [error, setError] = useState('')
  return <div className="shell-page"><header><h1>Supplier directory</h1>
    <p>Real U.S. supplier names with illustrative material offers and purchasing terms.</p></header>
    <label className="shell-check"><input type="checkbox" checked={onlyPreferred} onChange={e => filter(e.target.checked)}/> Preferred suppliers only</label>
    {error && <p role="alert">{error}</p>}
    <div className="directory-grid">{suppliers.filter(s => !onlyPreferred || state.preferred.includes(s.id)).map(s => {
      const preferred = state.preferred.includes(s.id)
      return <article className="directory-card" key={s.id}>
        <div className="directory-top flex items-center justify-between"><span className={'supplier-mark mark-'+s.id} aria-hidden="true">{s.name.split(' ').map(word=>word[0]).join('')}</span>
        {can(state,userId,'request') ? <button type="button" aria-label={'Prefer '+s.name} aria-pressed={preferred} className={'pref '+(preferred?'on':'')} onClick={async () => {
          try { await repository.execute(userId, { type:'prefer', supplierId:s.id, preferred:!preferred }); setError('') } catch(e) { setError(e instanceof Error ? e.message : 'Could not save preference.') }
        }}><Star size={16} fill={preferred?'currentColor':'none'}/><span className="icon-label">{preferred?'Preferred':'Prefer'}</span></button> : preferred && <span className="pref on">Preferred</span>}</div>
        <h2>{s.name}</h2><p className="location"><MapPin size={15}/><span className="icon-label">{s.location}</span></p>
        <h3>Materials with demo quotes</h3><div className="supplier-materials">{materials.filter(m => quotes.some(q=>q.supplierId===s.id && q.materialId===m.id)).map(m=><button key={m.id} onClick={()=>navigate('catalog/'+m.id)}>{m.name}</button>)}</div>
        <a className="source-link" href={s.website} target="_blank" rel="noreferrer">Supplier website <ExternalLink size={14}/></a>
      </article>
    })}</div>
    {onlyPreferred && !state.preferred.length && <p>No preferred suppliers yet. Clear the filter to choose a supplier.</p>}
  </div>
}
