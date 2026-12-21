import { Box, Building2, UserRound } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { ChatSkill } from '../core'
import { followPopupAnchor } from './popupAnchor'
import { tooltipDelayMs } from './motion'
import { useOverlayFade } from './OverlayPresence'

export function skillScope(skill: ChatSkill) {
  return 'userId' in skill ? 'Personal' : 'submittedBy' in skill ? 'Candidate' : 'Workspace'
}

export function SkillDetails({skill, descriptionId}: {
  skill: ChatSkill; descriptionId?: string
}) {
  const Icon = 'userId' in skill ? UserRound : Building2
  return <>
    <strong>{descriptionId && <Box size={14} aria-hidden="true"/>}{skill.name}</strong>
    <p id={descriptionId}>{'instructions' in skill ? skill.instructions : skill.description}</p>
    <span><Icon size={14} aria-hidden="true"/>{skillScope(skill)}</span>
  </>
}

function chipAt(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('.chat-skill') : null
}

export function useSkillPreview() {
  const [chip, setChip] = useState<HTMLElement | null>(null)
  const timer = useRef<number>()
  const cancel = useCallback(() => window.clearTimeout(timer.current), [])
  const dismiss = useCallback(() => {
    cancel()
    setChip(null)
  }, [cancel])
  useEffect(() => cancel, [cancel])
  useEffect(() => {
    if (!chip) return
    function outside(event: Event) {
      if (event.target instanceof Element && event.target.closest('.skill-tooltip')) return
      if (chipAt(event.target) !== chip) dismiss()
    }
    const events = new AbortController()
    const options = {signal:events.signal, capture:true}
    document.addEventListener('pointerdown', outside, options)
    document.addEventListener('keydown', dismiss, options)
    document.addEventListener('scroll', outside, options)
    return () => events.abort()
  }, [chip, dismiss])

  function enter(event: ReactPointerEvent) {
    const target = chipAt(event.target)
    if (!target || chipAt(event.relatedTarget) === target || event.buttons ||
        event.pointerType !== 'mouse' || !window.matchMedia('(min-width:761px)').matches) return
    cancel()
    if (target === chip) return
    setChip(null)
    timer.current = window.setTimeout(() => {
      if (target.isConnected && target.matches(':hover')) setChip(target)
    }, tooltipDelayMs)
  }
  function leave(event: ReactPointerEvent) {
    if (event.pointerType !== 'mouse' || chipAt(event.target) === chipAt(event.relatedTarget)) return
    cancel()
    // Let the pointer cross the small gap to scroll longer instructions.
    if (chip) timer.current = window.setTimeout(dismiss, 120)
  }
  function tap(target: EventTarget | null) {
    const item = chipAt(target)
    if (!item) return false
    cancel()
    setChip(item === chip ? null : item)
    return true
  }
  return {chip, enter, leave, tap, cancel, dismiss}
}

type Props = {
  chip: HTMLElement
  skill: ChatSkill
  onEnter: () => void
  onLeave: () => void
}

export function SkillPreview({chip, skill, onEnter, onLeave}: Props) {
  const popup = useRef<HTMLDivElement>(null)
  const id = useId()
  useOverlayFade(popup)
  useLayoutEffect(() => {
    const node = popup.current!
    chip.setAttribute('aria-describedby', id)
    const stop = followPopupAnchor(node, chip, (box, {left, top, width, height, gap}) => {
      const above = box.top - top - gap
      const below = top + height - box.bottom - gap
      const up = above >= Math.min(112, below)
      const available = left + width - box.left
      const size = Math.min(width, 340, Math.max(220, available))
      node.style.width = size + 'px'
      node.style.left = Math.min(left + width - size, Math.max(box.left, left)) + 'px'
      node.style.top = (up ? box.top - gap : box.bottom + gap) + 'px'
      node.style.transform = up ? 'translateY(-100%)' : ''
      node.style.setProperty('--skill-space', Math.max(0, up ? above : below) + 'px')
    })
    return () => { stop(); chip.removeAttribute('aria-describedby') }
  }, [chip, id])
  return createPortal(<div ref={popup} id={id} className="skill-preview skill-tooltip" role="tooltip"
    onPointerEnter={onEnter} onPointerLeave={event => { if (event.pointerType === 'mouse') onLeave() }}>
    <SkillDetails skill={skill}/>
  </div>, document.body)
}
