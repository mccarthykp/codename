import { Box, Building2, UserRound } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ChatSkill } from '../core'
import { tooltipDelayMs } from './motion'
import { useOverlayFade } from './OverlayPresence'

export function skillScope(skill: ChatSkill) {
  return 'userId' in skill ? 'Personal' : 'Workspace'
}

export function SkillDetails({skill, descriptionId, iconRef}: {
  skill: ChatSkill; descriptionId?: string; iconRef?: RefObject<SVGSVGElement>
}) {
  const Icon = 'userId' in skill ? UserRound : Building2
  return <>
    <strong>{iconRef && <Box ref={iconRef} size={14} aria-hidden="true"/>}{skill.name}</strong>
    <p id={descriptionId}>{skill.instructions}</p>
    <span><Icon size={14} aria-hidden="true"/>{skillScope(skill)}</span>
  </>
}

// Measure against the visible viewport, including changes made by a phone keyboard.
// The draft wrapper also changes size during line additions and removals.
export function followSkillAnchor(root: HTMLElement, anchor: HTMLElement | Range,
  place: (box: DOMRect, bounds: {left:number; top:number; width:number; height:number; gap:number}) => void) {
  const style = getComputedStyle(root)
  const edge = parseFloat(style.getPropertyValue('--menu-edge-space'))
  const gap = parseFloat(style.getPropertyValue('--menu-padding'))
  const viewport = window.visualViewport
  function position() {
    place(anchor.getBoundingClientRect(), {
      left:(viewport?.offsetLeft ?? 0) + edge,
      top:(viewport?.offsetTop ?? 0) + edge,
      width:(viewport?.width ?? window.innerWidth) - 2 * edge,
      height:(viewport?.height ?? window.innerHeight) - 2 * edge,
      gap,
    })
  }
  const element = anchor instanceof Range ? anchor.startContainer.parentElement : anchor
  const draft = element?.closest('.composer-draft')
  const resize = new ResizeObserver(position)
  if (draft) resize.observe(draft)
  let frame = 0
  function schedule(event: Event) {
    if (event.target instanceof Node && root.contains(event.target)) return
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; position() })
  }
  position()
  const events = new AbortController()
  const options = {signal:events.signal, passive:true}
  window.addEventListener('resize', schedule, options)
  window.addEventListener('scroll', schedule, {...options, capture:true})
  viewport?.addEventListener('resize', schedule, options)
  viewport?.addEventListener('scroll', schedule, options)
  return () => { events.abort(); resize.disconnect(); cancelAnimationFrame(frame) }
}

function chipAt(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('.chat-skill') : null
}

export function useSkillPreview() {
  const [chip, setChip] = useState<HTMLElement | null>(null)
  const timer = useRef<number>()
  const cancel = () => window.clearTimeout(timer.current)
  function dismiss() {
    cancel()
    setChip(null)
  }
  useEffect(() => cancel, [])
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
  }, [chip])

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
    const stop = followSkillAnchor(node, chip, (box, {left, top, width, height, gap}) => {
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
