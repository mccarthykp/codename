import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ShortcutKeys, type Trigger } from './KeyBindings'
import { createPortal } from 'react-dom'
import { OverlayPresence, useOverlayFade } from './OverlayPresence'
import { tooltipDelayMs } from './motion'
import { popupViewport } from './popupAnchor'

export function TooltipLabel({trigger, text, shortcut, mode}: {
  trigger: HTMLElement; text: string; shortcut: string | null; mode?: Trigger
}) {
  const label = useRef<HTMLDivElement>(null)
  useOverlayFade(label)
  useLayoutEffect(() => {
    const node = label.current!
    const box = trigger.getBoundingClientRect()
    const style = getComputedStyle(node)
    const bounds = popupViewport(style)
    const gap = parseFloat(style.getPropertyValue('--item-gap'))
    const end = bounds.left + bounds.width
    const limit = bounds.top + bounds.height
    const layout = trigger.dataset.tooltip
    const belowStart = layout === 'below-start'
    // Wrap at the right edge before shifting away from the trigger. Keep at
    // least the trigger's width available even when it is partly scrolled out.
    const room = belowStart ? Math.max(end - box.left, box.width) : bounds.width
    node.style.setProperty('--tooltip-room', Math.min(room, bounds.width) + 'px')
    const {width, height} = node.getBoundingClientRect()
    const left = box.left - gap - width
    const right = box.right + gap
    const fitsRight = right + width <= end
    const fitsLeft = left >= bounds.left
    let x = layout === 'left' && fitsLeft ? left : fitsRight ? right : left
    let y = box.top + (box.height - height) / 2
    // On narrow screens use a free row instead of covering the trigger.
    if (belowStart || layout === 'above' || (!fitsRight && !fitsLeft)) {
      x = belowStart ? box.left : box.left + (box.width - width) / 2
      const above = box.top - gap - height
      const below = box.bottom + gap
      const preferAbove = layout === 'above' ? above >= bounds.top : below + height > limit
      y = preferAbove ? above : below
    }
    const followsPointer = layout === 'pointer' && trigger.matches(':hover')
    if (followsPointer) {
      const pointerY = parseFloat(trigger.style.getPropertyValue('--pointer-y'))
      if (Number.isFinite(pointerY)) y = pointerY - height / 2
    }
    // Resize dismisses the tooltip, so its vertical bounds stay the same while visible.
    const bottom = limit - height
    node.style.left = Math.max(bounds.left, Math.min(x, end - width)) + 'px'
    let frame = 0
    function position() {
      frame = 0
      node.style.top = Math.max(bounds.top, Math.min(y, bottom)) + 'px'
    }
    position()
    if (!followsPointer) return
    function follow(event: PointerEvent) {
      y = event.clientY - height / 2
      if (!frame) frame = requestAnimationFrame(position)
    }
    trigger.addEventListener('pointermove', follow)
    return () => {
      trigger.removeEventListener('pointermove', follow)
      cancelAnimationFrame(frame)
    }
  }, [trigger, text, shortcut, mode])
  const tooltip = <div ref={label} role="tooltip" data-layout={trigger.dataset.tooltip} className="workspace-tooltip">
    <span className="tooltip-label">{text}</span>{shortcut && ' '}
    {shortcut && <ShortcutKeys value={shortcut} mode={mode}/>}
  </div>
  // Modal dialogs sit above the rest of the workspace in the browser's top layer.
  const dialog = trigger.closest('dialog')
  return dialog ? createPortal(tooltip, dialog) : tooltip
}

// Listen on the shared DOM ancestor so portaled rail links and the top bar share one label.
export const WorkspaceTooltip = memo(function WorkspaceTooltip({root, assigned}: {
  root: RefObject<HTMLElement>; assigned: ReadonlyMap<string, Trigger>
}) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const host = root.current!
    const events = new AbortController()
    const options = {signal: events.signal}
    let timer: number | undefined
    let target: HTMLElement | null = null
    function hide() {
      window.clearTimeout(timer)
      target = null
      setTrigger(null)
    }
    function hasKeyboardFocus(item: HTMLElement) {
      const mode = document.documentElement.dataset.input
      return mode === 'keyboard' ? item.matches(':focus') : !mode && item.matches(':focus-visible')
    }
    function show(event: PointerEvent | FocusEvent) {
      if ('pointerType' in event && event.pointerType === 'touch') return
      const item = event.target instanceof Element && event.target.closest<HTMLElement>('[data-tooltip]')
      if (!item || (event.relatedTarget instanceof Node && item.contains(event.relatedTarget))) return
      if ('buttons' in event && event.buttons) return
      if (event.type === 'focusin' && !hasKeyboardFocus(item)) return
      if (target === item) return
      hide()
      target = item
      timer = window.setTimeout(() => {
        if (item.isConnected && item.hasAttribute('data-tooltip') && (item.matches(':hover') || hasKeyboardFocus(item))) {
          setTrigger(item)
        }
      }, tooltipDelayMs)
    }
    function leave(event: PointerEvent | FocusEvent) {
      const item = event.target instanceof Element && event.target.closest('[data-tooltip]')
      if (!item || (event.relatedTarget instanceof Node && item.contains(event.relatedTarget))) return
      if (target === item) hide()
    }
    host.addEventListener('pointerover', show, options)
    host.addEventListener('pointerout', leave, options)
    host.addEventListener('focusin', show, options)
    host.addEventListener('focusout', leave, options)
    host.addEventListener('pointerdown', hide, {...options, capture: true})
    host.addEventListener('click', hide, {...options, capture: true})
    host.addEventListener('scroll', hide, {...options, capture: true})
    window.addEventListener('resize', hide, options)
    window.visualViewport?.addEventListener('resize', hide, options)
    window.addEventListener('keydown', event => { if (event.key === 'Escape') hide() }, options)
    return () => {
      window.clearTimeout(timer)
      events.abort()
    }
  }, [root])
  const title = trigger?.dataset.tooltipLabel || trigger?.getAttribute('aria-label')
  const shortcut = trigger?.getAttribute('aria-keyshortcuts') ?? null
  return <OverlayPresence>{trigger && title &&
    <TooltipLabel trigger={trigger} text={title} shortcut={shortcut} mode={shortcut ? assigned.get(shortcut) : undefined}/>}
  </OverlayPresence>
})
