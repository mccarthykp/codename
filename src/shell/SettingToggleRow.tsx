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
      <strong>{title}</strong>
      <div id={id}>
        <small>{description}</small>
        {hint && <small>{hint}</small>}
      </div>
    </div>
    <label className="setting-switch-target"
      onPointerEnter={event => setHovered(event.pointerType !== 'touch' && window.matchMedia('(min-width:761px) and (hover:hover)').matches)}
      onPointerDown={event => { if (event.pointerType === 'touch') setHovered(true) }}
      onPointerUp={event => { if (event.pointerType === 'touch') setHovered(false) }}
      onPointerLeave={() => setHovered(false)} onPointerCancel={() => setHovered(false)}>
      <span className="setting-switch-track" ref={track}>
        <input className="setting-switch" type="checkbox" role="switch" checked={checked} disabled={disabled}
          aria-label={title} aria-describedby={id} onChange={onChange} />
        <span className="setting-switch-dot" aria-hidden="true" />
      </span>
    </label>
  </div>
}
