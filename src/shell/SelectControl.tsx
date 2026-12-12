import { useLayoutEffect, useRef, type SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'

export function SelectControl(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const control = useRef<HTMLSelectElement>(null)
  // The browser resolves the selection, including implicit values and disabled placeholders.
  useLayoutEffect(() => {
    const select = control.current!
    select.style.setProperty('--selected-index', String(Math.max(0, select.selectedIndex)))
    select.style.setProperty('--option-count', String(select.options.length))
  }, [props.value, props.children])

  return <span className="select-control inline-grid max-w-full min-w-0 text-ink">
    <select {...props} ref={control}/>
    <ChevronDown aria-hidden="true"/>
  </span>
}
