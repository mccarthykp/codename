import { MotionList } from './MotionList'
import { useState } from 'react'
import { MapPin, Star, ExternalLink } from 'lucide-react'
import { suppliers, repository, can } from '../core'
import type { State } from '../core'

export function Directory({ state, userId }: { state: State, userId: string }) {
  const canPrefer = can(state, userId, 'request')
  const [onlyPreferred, filter] = useState(false)
  const [error, setError] = useState('')
  async function setPreferred(supplierId: string, preferred: boolean) {
    try {
      await repository.execute(userId, { type: 'prefer', supplierId, preferred })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save preference.')
    }
  }

  return <div className="shell-page"><header><h1>Supplier directory</h1>
    <p>Real U.S. supplier names with illustrative material offers and purchasing terms.</p></header>
    <label className="shell-check">Preferred suppliers only<input type="checkbox" checked={onlyPreferred} onChange={e => filter(e.target.checked)}/></label>
    {error && <p role="alert">{error}</p>}
    <MotionList className="directory-grid">{suppliers.filter(s => !onlyPreferred || state.preferred.includes(s.id)).map(s => {
      const preferred = state.preferred.includes(s.id)
      return <article className="directory-card" key={s.id}>
        <div className="directory-top flex items-center justify-between">
          <span className={'supplier-mark mark-' + s.id} aria-hidden="true">{s.name.split(' ').map(word => word[0]).join('')}</span>
          {canPrefer ? <button type="button" className="supplier-star" aria-label={'Prefer ' + s.name}
            aria-pressed={preferred} data-tooltip="auto" data-tooltip-label={preferred ? 'Remove from preferred suppliers' : 'Mark as preferred supplier'}
            onClick={() => setPreferred(s.id, !preferred)}>
            <Star aria-hidden="true"/>
          </button> : preferred && <span className="supplier-star" role="img" aria-label="Preferred supplier">
            <Star aria-hidden="true"/>
          </span>}
        </div>
        <h2>{s.name}</h2><p className="location"><MapPin size={15}/><span className="icon-label">{s.location}</span></p>
        <a className="source-link" href={s.website} target="_blank" rel="noreferrer">Supplier website <ExternalLink size={14}/></a>
      </article>
    })}</MotionList>
    {onlyPreferred && !state.preferred.length && <p>No preferred suppliers yet. Clear the filter to choose a supplier.</p>}
  </div>
}
