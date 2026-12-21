import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { effortLabels, modelLabel, type EffortLevel, type WorkspaceModel } from '../core'
import { Disclosure, OverlayPresence, useOverlayFade } from './OverlayPresence'
import { followPopupAnchor } from './popupAnchor'

type Options = {
  codename: boolean
  config: WorkspaceModel | null
  selected?: string
  levels: readonly EffortLevel[]
  effort?: EffortLevel
  select: (model: string, effort?: EffortLevel) => void
}

function displayName(config: WorkspaceModel | null, model?: string) {
  if (model === undefined) return 'No models available'
  return model && config ? modelLabel(config.provider, model) : 'codename model'
}

export function AgentPicker({tabIndex, ...props}: Options & {tabIndex?:number}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const dismiss = useCallback(() => setOpen(false), [])
  const {selected, config, effort} = props
  const label = displayName(config, selected)
  const current = effort ? effortLabels[effort] : ''
  const disabled = selected === undefined
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  return <>
    <button ref={trigger} type="button" className="composer-model" tabIndex={tabIndex} disabled={disabled}
      aria-label={'Agent model, ' + label + (current ? ', ' + current + ' effort' : '')}
      aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? id : undefined}
      onClick={() => setOpen(!open)} onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        setOpen(true)
      }}>
      <span className="truncate">{label}</span>
      {current && <span className="composer-effort">{current}</span>}
    </button>
    <OverlayPresence>
      {open && !disabled && <PickerMenu {...props} id={id} trigger={trigger} dismiss={dismiss}/>}
    </OverlayPresence>
  </>
}

function PickerMenu({id, trigger, dismiss, config, codename, selected, effort, levels, select}: Options & {
  id: string
  trigger: RefObject<HTMLButtonElement>
  dismiss: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const selectedButton = useRef<HTMLButtonElement>(null)
  const visible = useOverlayFade(menu)
  const models = [...(codename ? [''] : []), ...(config?.models ?? [])]
  const index = effort ? levels.indexOf(effort) : -1

  useLayoutEffect(() => {
    if (!visible) return
    const root = menu.current!
    const button = trigger.current!
    const style = getComputedStyle(root)
    const row = parseFloat(style.getPropertyValue('--menu-row-height'))
    const maxWidth = parseFloat(style.getPropertyValue('--agent-picker-width'))
    // Leave room for effort to appear without flipping the menu across the trigger.
    const preferred = row * (Math.min(models.length, 5) + (config ? 3 : 0))
    return followPopupAnchor(root, button, (box, {left, top, width, height, gap}) => {
      const above = box.top - top - gap
      const below = top + height - box.bottom - gap
      const up = below < preferred + 2 * gap && above > below
      const size = Math.min(maxWidth, width)
      root.style.width = size + 'px'
      root.style.left = Math.max(left, Math.min(box.right - size, left + width - size)) + 'px'
      root.style.maxHeight = Math.max(0, up ? above : below) + 'px'
      root.style.top = up ? 'auto' : box.bottom + gap + 'px'
      root.style.bottom = up ? window.innerHeight - box.top + gap + 'px' : 'auto'
    })
  }, [visible, trigger, models.length, config])

  useLayoutEffect(() => {
    if (visible) selectedButton.current?.focus({preventScroll:true})
  }, [visible])

  useEffect(() => {
    if (!visible) return
    function outside(event: Event) {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [visible, trigger, dismiss])

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const root = event.currentTarget
    const target = event.target
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismiss()
      trigger.current?.focus({preventScroll:true})
      return
    }
    if (event.key === 'Tab') {
      // The popup lives outside the composer. Tab between its two controls
      // before returning to the composer's natural tab order.
      const slider = root.querySelector<HTMLInputElement>('input:enabled')
      const inModels = target instanceof Element && target.closest('.agent-models')
      if (slider && (event.shiftKey ? target === slider : inModels)) {
        event.preventDefault()
        if (event.shiftKey) selectedButton.current?.focus()
        else slider.focus()
        return
      }
      if (event.shiftKey) event.preventDefault()
      dismiss()
      trigger.current?.focus({preventScroll:true})
      return
    }
    if (!(target instanceof HTMLButtonElement) || !target.closest('.agent-models') ||
        !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.agent-models button'))
    const current = buttons.indexOf(target)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }

  return createPortal(<div id={id} ref={menu} role="dialog" aria-label="Model and effort"
    className="agent-picker overlay-scroll" onKeyDown={keys}>
    <div role="group" aria-label="Available models" className="agent-models overlay-scroll">
      {models.map(model => <button type="button" key={model} aria-pressed={model === selected}
        ref={model === selected ? selectedButton : undefined} tabIndex={model === selected ? 0 : -1}
        onClick={() => { if (model !== selected) select(model) }}>
        <span className="truncate">{displayName(config, model)}</span>
        {model === selected && <span className="checkmark" aria-hidden="true"/>}
      </button>)}
    </div>
    <Disclosure open={!!effort} animateInitial={false}>
      {effort && <div className="effort-control">
        <label htmlFor={id + '-effort'}>Reasoning effort</label>
        <input type="range" id={id + '-effort'} min={0} max={levels.length - 1} step={1}
          value={index} aria-valuetext={effortLabels[effort]} disabled={levels.length === 1}
          style={{'--effort':levels.length === 1 ? .5 : index / (levels.length - 1)} as CSSProperties}
          onChange={event => select(selected!, levels[event.currentTarget.valueAsNumber])}/>
        <div className="effort-labels">
          {levels.map(level => <button key={level} type="button" tabIndex={-1} aria-pressed={level === effort}
            disabled={levels.length === 1} onClick={() => {
              if (level !== effort) select(selected!, level)
            }}>{effortLabels[level]}</button>)}
        </div>
      </div>}
    </Disclosure>
  </div>, document.body)
}
