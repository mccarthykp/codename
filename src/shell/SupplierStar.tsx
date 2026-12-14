import { Star } from 'lucide-react'

export function PreferredFilter({ active, onChange }: { active: boolean, onChange: (active: boolean) => void }) {
  return <button type="button" className="preferred-filter" aria-pressed={active} onClick={() => onChange(!active)}>
    Preferred only<Star aria-hidden="true" />
  </button>
}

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
