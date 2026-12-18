import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'

type Props<Id extends string> = {
  label: string
  options: readonly {id: Id; label: string}[]
  selected: readonly Id[]
  disabled: boolean
  change: (values: Id[]) => void
}

// Shared by the model and effort lists. This is a disclosure with native
// checkboxes, so multi-selection requires no special keys or gestures.
export function ModelPicker<Id extends string>({label, options, selected, disabled, change}: Props<Id>) {
  const id = useId()
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    if (!open) return
    const field = anchor.current!
    const popup = menu.current!
    const panel = field.closest('.settings-panel')!
    function position() {
      const bounds = field.getBoundingClientRect()
      const parent = panel.getBoundingClientRect()
      const inset = parseFloat(getComputedStyle(popup).getPropertyValue('--menu-edge-space'))
      const below = parent.bottom - bounds.bottom - inset
      const above = bounds.top - parent.top - inset
      const up = below < popup.scrollHeight && above > below
      popup.dataset.above = String(up)
      popup.style.maxHeight = Math.max(0, up ? above : below) + 'px'
    }
    position()
    const initial = popup.querySelector<HTMLInputElement>('input:checked') ?? popup.querySelector('input')
    initial?.focus({preventScroll:true})
    window.addEventListener('resize', position)
    panel.addEventListener('scroll', position)
    return () => {
      window.removeEventListener('resize', position)
      panel.removeEventListener('scroll', position)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function outside(event: Event) {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [open])

  function keys(event: KeyboardEvent) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus({preventScroll:true})
    }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      event.target.click()
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (!open) return setOpen(true)
    const items = Array.from(menu.current!.querySelectorAll('input'))
    const index = items.indexOf(event.target as HTMLInputElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next].focus()
  }

  function toggle(value: Id, checked: boolean) {
    const chosen = new Set(selected)
    if (checked) chosen.add(value)
    else chosen.delete(value)
    change(options.map(option => option.id).filter(id => chosen.has(id)))
  }

  return <div className="mg-role-field">
    <span id={id}>Available {label}</span>
    <div className="model-picker" ref={anchor} onKeyDown={keys}>
      <button ref={trigger} type="button" disabled={disabled} aria-expanded={open}
        onMouseDown={event => { if (open) event.preventDefault() }}
        aria-controls={open ? id + '-options' : undefined} aria-labelledby={id + ' ' + id + '-summary'}
        onClick={() => setOpen(value => !value)}>
        <span id={id + '-summary'}>{selected.length === 0 ? 'Select ' + label : selected.length === 1
          ? options.find(option => option.id === selected[0])?.label : selected.length + ' ' + label + ' enabled'}</span>
        <ChevronDown size={14} aria-hidden="true"/>
      </button>
      {open && <div className="model-options" id={id + '-options'} ref={menu} role="group" aria-labelledby={id}>
        {/* Keep focus in the menu until the native label click reaches its checkbox. */}
        {options.map(({id, label}) => <label key={id} onMouseDown={event => {
          // WebKit otherwise moves focus to the scrolling panel before the
          // checkbox click and the outside-focus listener closes the menu.
          event.preventDefault()
          if (event.target instanceof HTMLInputElement) event.target.focus({preventScroll:true})
        }}>
          <span>{label}</span>
          <span className="model-check">
            <input type="checkbox" checked={selected.includes(id)} onChange={event => toggle(id, event.target.checked)} />
          </span>
        </label>)}
      </div>}
    </div>
  </div>
}
