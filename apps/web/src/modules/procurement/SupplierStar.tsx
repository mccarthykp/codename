import { memo } from 'react'
import { useShortcut } from '../../shell/KeyBindings'
import { Star } from 'lucide-react'

export const PreferredFilter = memo(function PreferredFilter({ active, onChange }: { active: boolean, onChange: (active: boolean) => void }) {
  const shortcut = useShortcut('preferred')
  return <label className="preferred-filter">
    <span className="icon-label">Preferred only</span>
    <input type="checkbox" aria-keyshortcuts={shortcut} checked={active} onChange={event => onChange(event.currentTarget.checked)} />
  </label>
})

type SupplierStarProps = {
  name: string
  preferred: boolean
  disabled?: boolean
  onToggle?: () => void
}

export function SupplierStar({ name, preferred, disabled, onToggle }: SupplierStarProps) {
  const icon = <Star aria-hidden="true" />
  if (!onToggle) {
    return preferred ? <span className="supplier-star" role="img" aria-label="Preferred supplier">{icon}</span> : null
  }
  return <button type="button" className="supplier-star" aria-label={'Prefer ' + name}
    aria-pressed={preferred} disabled={disabled} onClick={onToggle}>
    {icon}
  </button>
}
