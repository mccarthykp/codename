import { useLayoutEffect, useRef, type SelectHTMLAttributes } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {icon?: LucideIcon}

export function SelectControl({icon: Icon, ...props}: SelectProps) {
  const control = useRef<HTMLSelectElement>(null)
  // The browser resolves the selection, including implicit values and disabled placeholders.
  useLayoutEffect(() => {
    const select = control.current!
    select.style.setProperty('--selected-index', String(Math.max(0, select.selectedIndex)))
    select.style.setProperty('--option-count', String(select.options.length))
  }, [props.value, props.children])

  const Glyph = Icon ?? ChevronDown
  return <span className={Icon ? 'select-control icon-select' : 'select-control inline-grid max-w-full min-w-0 text-ink'}>
    <select {...props} ref={control}/>
    <Glyph aria-hidden="true"/>
  </span>
}
