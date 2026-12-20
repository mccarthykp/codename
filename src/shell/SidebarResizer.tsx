import { memo, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Density } from './useDensity'
import type { SidebarSize } from './useSidebarPreference'

type Props = {
  tabs: string
  density: Density
  size: SidebarSize
  lastWidth: Exclude<SidebarSize, 'compact'>
  shortcut?: string
  preview: (compact: boolean | null) => void
  resize: (size: SidebarSize) => void
  toggle: () => void
}

function limits(root: HTMLElement) {
  const panel = root.querySelector<HTMLElement>('.nav-panel')!
  const style = getComputedStyle(root)
  const max = parseFloat(style.getPropertyValue('--expanded-rail'))
  const preferred = parseFloat(style.getPropertyValue('--sidebar-default'))
  const start = parseFloat(style.paddingLeft)
  // Actual label widths include the current font and permissions. Keep closed
  // module rows in the measurement, even while only the icon rail is visible.
  const edge = panel.getBoundingClientRect().right - start
  const widths = Array.from(panel.querySelectorAll<HTMLElement>('.nav-link'), link => {
    const style = getComputedStyle(link)
    const outside = edge - link.getBoundingClientRect().width
    return outside + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) +
      parseFloat(style.columnGap) + link.querySelector('svg')!.getBoundingClientRect().width +
      link.querySelector('span')!.getBoundingClientRect().width
  })
  return {min: Math.min(max, Math.ceil(Math.max(...widths))), preferred, max, start}
}

export const SidebarResizer = memo(function SidebarResizer({tabs, density, size, lastWidth, shortcut, preview, resize, toggle}: Props) {
  const handle = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    id: number; offset: number; frame: number; moved: boolean
    startX: number; startY: number; x: number; y: number
  } | null>(null)
  const [range, setRange] = useState({min:0, max:0, preferred:0, start:0})
  const [live, setLive] = useState<number | null>(null)
  const {min, max, preferred, start} = range
  const width = live ?? (size === 'compact' ? 0 : size === 'full' ? max : Math.min(max, Math.max(min, size === 'default' ? preferred : size)))

  useLayoutEffect(() => {
    const root = handle.current!.closest<HTMLElement>('.workspace')!
    function measure() {
      if (drag.current) return
      const next = limits(root)
      setRange(old => old.min === next.min && old.max === next.max && old.preferred === next.preferred && old.start === next.start ? old : next)
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    root.querySelectorAll('.nav-panel .nav-link > :is(svg, span), .area-rail, .nav-panel nav').forEach(el => observer?.observe(el))
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [tabs, density])

  useLayoutEffect(() => {
    const root = handle.current!.closest<HTMLElement>('.workspace')!
    // Keep the expanded panel laid out behind the clip during animated toggles.
    if (width) root.style.setProperty('--sidebar-width', width + 'px')
  }, [width])

  // Look beyond the hit target without placing an invisible layer over adjacent controls.
  useLayoutEffect(() => {
    const el = handle.current!
    const workspace = el.closest<HTMLElement>('.workspace')!
    const reach = 24
    let frame = 0, x = 0, y = 0
    let visible = false
    function clear() {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      if (visible) el.style.removeProperty('--edge-proximity')
      visible = false
    }
    function highlight() {
      frame = 0
      if (drag.current) return
      const box = el.getBoundingClientRect()
      const distance = Math.hypot(x - (box.left + box.width / 2), Math.max(0, box.top - y, y - box.bottom))
      if (distance >= reach) return clear()
      visible = true
      el.style.setProperty('--pointer-y', y + 'px')
      el.style.setProperty('--edge-proximity', String(1 - distance / reach))
    }
    function follow(event: globalThis.PointerEvent) {
      if (drag.current || event.pointerType === 'touch' || event.buttons ||
          event.target instanceof Element && event.target.closest('.account-menu') ||
          event.clientX > start + max + reach || !workspace.contains(event.target as Node)) return clear()
      x = event.clientX
      y = event.clientY
      if (!frame) frame = requestAnimationFrame(highlight)
    }
    document.addEventListener('pointermove', follow, {passive:true, capture:true})
    document.addEventListener('pointerleave', clear)
    window.addEventListener('blur', clear)
    return () => {
      clear()
      document.removeEventListener('pointermove', follow, true)
      document.removeEventListener('pointerleave', clear)
      window.removeEventListener('blur', clear)
    }
  }, [start, max, size])

  useLayoutEffect(() => {
    const root = handle.current!.closest<HTMLElement>('.workspace')!
    const el = handle.current!
    function cancel() {
      if (drag.current) {
        if (el.hasPointerCapture(drag.current.id)) el.releasePointerCapture(drag.current.id)
        cancelAnimationFrame(drag.current.frame)
        drag.current = null
        preview(null)
        setLive(null)
      }
    }
    function escape(event: KeyboardEvent) {
      if (drag.current && event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel, true)
    return () => {
      cancel()
      root.style.removeProperty('--sidebar-width')
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel, true)
    }
  }, [preview])

  function sample(x: number, y: number) {
    const current = drag.current!
    handle.current!.style.setProperty('--pointer-y', y + 'px')
    // A few pixels of pointer jitter should still count as a click.
    if (!current.moved && Math.hypot(x - current.startX, y - current.startY) < 3) return
    current.moved = true
    const proposed = Math.round(x - current.offset)
    const next = proposed < min ? 0 : Math.min(proposed, max)
    setLive(next)
    preview(next === 0)
    return next
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    cancelAnimationFrame(current.frame)
    if (event.type === 'pointerup') {
      const next = sample(event.clientX, event.clientY)
      if (next === undefined) resize(size === 'compact' ? lastWidth : 'compact')
      else resize(next === 0 ? 'compact' : next)
    }
    drag.current = null
    preview(null)
    setLive(null)
  }

  return <div ref={handle} className="sidebar-resizer" role="separator" tabIndex={0}
    aria-label="Resize sidebar" aria-orientation="vertical" aria-controls="workspace-sidebar"
    data-tooltip="pointer" data-tooltip-label={width ? 'Drag to resize\nClick to collapse' : 'Drag to resize\nClick to expand'}
    onPointerEnter={event => event.currentTarget.style.setProperty('--pointer-y', event.clientY + 'px')}
    aria-keyshortcuts={shortcut} aria-valuenow={max ? Math.round(width / max * 100) : 0}
    aria-valuetext={width ? width + ' pixels' : 'Collapsed'} data-dragging={live !== null || undefined}
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary || drag.current) return
      event.preventDefault()
      const el = event.currentTarget
      const box = el.getBoundingClientRect()
      el.setPointerCapture(event.pointerId)
      drag.current = {id:event.pointerId, offset:event.clientX - (box.left + box.width / 2) + start, frame:0,
        startX:event.clientX, startY:event.clientY, x:event.clientX, y:event.clientY, moved:false}
      setLive(width)
      el.style.setProperty('--pointer-y', event.clientY + 'px')
    }}
    onPointerMove={({pointerId, clientX, clientY}) => {
      const current = drag.current
      if (!current || current.id !== pointerId) return
      current.x = clientX
      current.y = clientY
      if (current.frame) return
      current.frame = requestAnimationFrame(() => {
        current.frame = 0
        sample(current.x, current.y)
      })
    }}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
    onKeyDown={event => {
      if (drag.current || event.defaultPrevented) return
      const step = event.shiftKey ? 1 : 8
      switch (event.key) {
        case 'Enter': toggle(); break
        case 'Home': resize('compact'); break
        case 'End': resize('full'); break
        case 'ArrowLeft': resize(width <= min ? 'compact' : Math.max(min, width - step)); break
        case 'ArrowRight': resize(width ? Math.min(max, width + step) : min); break
        default: return
      }
      event.preventDefault()
    }}/>
})
