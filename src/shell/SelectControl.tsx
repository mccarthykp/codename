import type { SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'

export function SelectControl(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <span className="select-control"><select {...props}/><ChevronDown aria-hidden="true"/></span>
}
