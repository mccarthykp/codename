import { Card, PageHeader } from '../../design/patterns'
import { MotionList } from '../../shell/MotionList'
import { memo, useCallback, useState } from 'react'
import { MapPin, ExternalLink } from 'lucide-react'
import { PreferredFilter, SupplierStar } from './SupplierStar'
import { suppliers, repository, can } from '../../core'
import type { State, Supplier } from '../../core'

const SupplierCard = memo(function SupplierCard({supplier: s, preferred, onChange}: {
  supplier: Supplier
  preferred: boolean
  onChange?: (id: string, preferred: boolean) => void
}) {
  return <Card as="article" className="directory-card">
    <div className="directory-top flex items-center justify-between">
      <span className={'supplier-mark mark-' + s.id} aria-hidden="true">{s.name.split(' ').map(word => word[0]).join('')}</span>
      <SupplierStar name={s.name} preferred={preferred}
        onToggle={onChange ? () => onChange(s.id, !preferred) : undefined} />
    </div>
    <h2>{s.name}</h2><p className="location"><MapPin size={15}/><span className="icon-label">{s.location}</span></p>
    <a className="source-link" href={s.website} target="_blank" rel="noreferrer"><span className="icon-label">Supplier website</span><ExternalLink size={14}/></a>
  </Card>
})

export function Directory({ state, userId }: { state: State, userId: string }) {
  const canPrefer = can(state, userId, 'request')
  const [onlyPreferred, filter] = useState(false)
  const [error, setError] = useState('')
  const setPreferred = useCallback(async (supplierId: string, preferred: boolean) => {
    try {
      await repository.execute(userId, { type: 'prefer', supplierId, preferred })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save preference.')
    }
  }, [userId])

  return <div className="shell-page"><PageHeader title="Supplier directory"
    description="Real U.S. supplier names with illustrative material offers and purchasing terms."/>
    <PreferredFilter active={onlyPreferred} onChange={filter} />
    {error && <p role="alert">{error}</p>}
    <MotionList className="directory-grid">{suppliers.filter(s => !onlyPreferred || state.preferred.includes(s.id)).map(s =>
      <SupplierCard key={s.id} supplier={s} preferred={state.preferred.includes(s.id)} onChange={canPrefer ? setPreferred : undefined}/>
    )}</MotionList>
    {onlyPreferred && !state.preferred.length && <p>No preferred suppliers yet. Clear the filter to choose a supplier.</p>}
  </div>
}
