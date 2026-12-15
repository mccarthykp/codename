import { useId, useRef, useState } from 'react'
import { settingSwitchMotion, useMotionClasses } from './motion'

interface SettingToggleRowProps {
  title: string
  description: string
  hint?: string
  checked: boolean
  disabled?: boolean
  onChange: () => void
}

export function SettingToggleRow({ title, description, hint, checked, disabled, onChange }: SettingToggleRowProps) {
  const id = useId()
  const track = useRef<HTMLSpanElement>(null)
  const [hovered, setHovered] = useState(false)
  useMotionClasses(track, {'is-on': checked, 'is-hovered': hovered && !disabled},
    settingSwitchMotion, '--switch-duration-ms')
  return <div className="setting-toggle-row">
    <div>
      <strong id={id + '-title'}>{title}</strong>
      <div id={id + '-description'}>
        <small>{description}</small>
        {hint && <small>{hint}</small>}
      </div>
    </div>
    <span className="setting-switch-track" ref={track}
      onPointerEnter={event => setHovered(event.pointerType !== 'touch' && window.matchMedia('(min-width:761px) and (hover:hover)').matches)}
      onPointerDown={event => { if (event.pointerType === 'touch') setHovered(true) }}
      onPointerUp={event => { if (event.pointerType === 'touch') setHovered(false) }}
      onPointerLeave={() => setHovered(false)} onPointerCancel={() => setHovered(false)}>
      <input className="setting-switch" type="checkbox" role="switch" checked={checked} disabled={disabled}
        aria-labelledby={id + '-title'} aria-describedby={id + '-description'} onChange={onChange} />
      <span className="setting-switch-dot" aria-hidden="true" />
    </span>
  </div>
}
