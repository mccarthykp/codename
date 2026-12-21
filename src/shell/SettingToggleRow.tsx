import { useId, useRef, useState } from 'react'
import { settingSwitchMotion, useMotionClasses } from './motion'

export type ToggleHint = string | { prerequisite: string; met: boolean }

interface SettingToggleRowProps {
  title: string
  description: string
  hint?: ToggleHint
  checked: boolean
  disabled?: boolean
  onChange: () => void
}

export function SettingToggleRow({ title, description, hint, checked, disabled, onChange }: SettingToggleRowProps) {
  const id = useId()
  const requirement = typeof hint === 'object' ? hint : undefined
  return <div className="setting-toggle-row">
    <div>
      {requirement ? <div className="setting-toggle-title">
        <strong>{title}</strong>
        <small id={id + '-requirement'} aria-hidden={requirement.met}>{requirement.prerequisite}</small>
      </div> : <strong>{title}</strong>}
      <div id={id}>
        <small>{description}</small>
        {typeof hint === 'string' && <small>{hint}</small>}
      </div>
    </div>
    <SettingSwitch title={title} checked={checked} disabled={disabled} onChange={onChange}
      description={requirement && !requirement.met ? id + ' ' + id + '-requirement' : id}/>
  </div>
}

export function SettingSwitch({title,checked,disabled,onChange,description}: Omit<SettingToggleRowProps,'description'> & {description?:string}) {
  const track = useRef<HTMLSpanElement>(null)
  const [hovered, setHovered] = useState(false)
  useMotionClasses(track, {'is-on': checked, 'is-hovered': hovered && !disabled},
    settingSwitchMotion, '--switch-duration-ms')
  return <label className="setting-switch-target"
    onPointerEnter={event => setHovered(event.pointerType !== 'touch' && window.matchMedia('(min-width:761px) and (hover:hover)').matches)}
    onPointerDown={event => { if (event.pointerType === 'touch') setHovered(true) }}
    onPointerUp={event => { if (event.pointerType === 'touch') setHovered(false) }}
    onPointerLeave={() => setHovered(false)} onPointerCancel={() => setHovered(false)}>
    <span className="setting-switch-track" ref={track}>
      <input className="setting-switch" type="checkbox" role="switch" checked={checked} disabled={disabled}
        aria-label={title} aria-describedby={description}
        onChange={onChange} />
      <span className="setting-switch-dot" aria-hidden="true" />
    </span>
  </label>
}
