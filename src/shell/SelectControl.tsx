import type { SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'

export function SelectControl(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <span className="select-control relative inline-grid max-w-full min-w-0 text-ink"><select {...props}/><ChevronDown aria-hidden="true"/></span>
}
