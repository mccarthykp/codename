import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { canAnimate, play, seconds } from './motion'

type Order = {ids: string[]; save: (value: string) => void}
type Slot = { id: string; top: number; height: number; center: number }
type FloatingRow = { id: string; left: number; top: number; width: number; height: number }
type DragLayout = { slots: Slot[]; source: number; floating: FloatingRow; row: HTMLElement }
type Hold = {
  id: number; x: number; y: number; currentY: number; timer: number; canceled?: boolean
  layout?: DragLayout
}
type Preview = { floating: FloatingRow; target: string | null; offsets: Map<string, number> }

function moveTo<T>(rows: T[], source: number, destination: number) {
  const next = rows.slice()
  next.splice(source, 1)
  next.splice(destination, 0, rows[source])
  return next
}

// Only direct children participate. A module's links have their own independent order.
const rowSelector = ':scope > :is([data-nav-path], [data-nav-group])'
function rowId(row: HTMLElement) {
  return row.dataset.navPath ?? row.dataset.navGroup
}

function measure(list: HTMLElement, id: string) {
  const origin = list.getBoundingClientRect().top - list.scrollTop
  const rows = Array.from(list.querySelectorAll<HTMLElement>(rowSelector))
  const slots = rows.map(row => {
    const bounds = row.getBoundingClientRect()
    const handle = row.querySelector('.nav-disclosure')?.getBoundingClientRect() ?? bounds
    return {id: rowId(row)!, top: bounds.top - origin, height: bounds.height, center: handle.top + handle.height / 2 - origin}
  })
  const source = slots.findIndex(slot => slot.id === id)
  const row = rows[source]
  const {left, top, width, height} = row.getBoundingClientRect()
  return {slots, source, row, floating: {id, left, top, width, height}}
}

// Hit-test resting handles, even as the other rows move. Sideways motion never changes the target.
function previewAt(layout: DragLayout, list: HTMLElement, y: number, previous?: Preview | null): Preview {
  const { slots, floating } = layout
  const bounds = list.getBoundingClientRect()
  const pointerY = y - bounds.top + list.scrollTop
  const last = slots[slots.length - 1]
  if (y < bounds.top || y > bounds.bottom || pointerY < slots[0].top || pointerY > last.top + last.height) {
    return previous?.target === null ? previous : { floating, target: null, offsets: new Map() }
  }
  const destination = slots.findIndex((slot, index) => {
    const next = slots[index + 1]
    return !next || pointerY < (slot.center + next.center) / 2
  })
  const target = slots[destination].id
  if (previous?.target === target) return previous
  // Keep the measured gaps while exchanging groups of different heights, including folded ones.
  const offsets = new Map<string, number>()
  let top = slots[0].top
  moveTo(slots, layout.source, destination).forEach((row, index) => {
    offsets.set(row.id, top - row.top)
    const next = slots[index + 1]
    if (next) top += row.height + next.top - slots[index].top - slots[index].height
  })
  return {floating, target, offsets}
}

export function useNavigationReorder<T extends HTMLElement = HTMLElement>(
  order: Order, visible: string[], section?: string, collapsed = false,
) {
  const list = useRef<T>(null)
  const slot = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Preview | null>(null)
  const [landing, setLanding] = useState<FloatingRow | null>(null)
  const [announcement, announce] = useState('')
  const helpId = useId()
  const hold = useRef<Hold | null>(null)
  const dropPositions = useRef<Map<HTMLElement, DOMRect> | null>(null)
  const suppressClick = useRef(false)
  const keyboardHandle = useRef<HTMLElement | null>(null)

  // Moving a DOM node can clear focus. Restore it during the reorder commit
  // so a later animation frame cannot steal the next keyboard interaction.
  useLayoutEffect(() => {
    const handle = keyboardHandle.current
    keyboardHandle.current = null
    if (handle?.isConnected && document.activeElement === document.body) handle.focus()
  }, [order.ids])

  // Recalculate sibling and placeholder motion only when the landing slot changes.
  const previewRows = useRef(new Map<HTMLElement, { offset: number; cancel?: () => void }>())
  useLayoutEffect(() => {
    const rows = previewRows.current
    if (!drag || !list.current) {
      for (const [row, state] of rows) {
        state.cancel?.()
        row.style.transform = ''
      }
      rows.clear()
      return
    }
    const changes = Array.from(list.current.querySelectorAll<HTMLElement>(rowSelector + ', :scope > .nav-drag-slot')).flatMap(row => {
      if (rowId(row) === drag.floating.id) return []
      const offset = drag.offsets.get(rowId(row) ?? drag.floating.id) ?? 0
      const prior = rows.get(row)
      if ((prior?.offset ?? 0) === offset) return []
      return [{ row, offset, prior, from: getComputedStyle(row).transform }]
    })
    const duration = seconds(list.current, '--reorder-duration-ms')
    for (const { row, offset, prior, from } of changes) {
      prior?.cancel?.()
      const to = offset ? 'translateY(' + offset + 'px)' : 'none'
      row.style.transform = to
      rows.set(row, { offset, cancel: canAnimate() ? play(row, {transform: [from, to]}, duration, 'out') : undefined })
    }
  }, [drag])
  const settling = useRef(new Set<() => void>())
  const stopSettling = useCallback(() => {
    settling.current.forEach(cancel => cancel())
    settling.current.clear()
  }, [])
  useLayoutEffect(() => () => {
    stopSettling()
    for (const state of previewRows.current.values()) state.cancel?.()
  }, [stopSettling])

  useLayoutEffect(() => {
    const positions = dropPositions.current
    if (!positions) return
    dropPositions.current = null
    // Read every final slot before writing a transform, including keyboard reorders.
    const duration = seconds(list.current!, '--reorder-duration-ms')
    const moves = Array.from(positions, ([row, before]) => {
      const isLanding = landing?.id === rowId(row) && slot.current !== null
      const after = isLanding ? slot.current!.getBoundingClientRect() : row.getBoundingClientRect()
      return {row, before, after, isLanding}
    })
    for (const {row, before, after, isLanding} of moves) {
      if (isLanding) {
        row.style.left = after.left + 'px'
        row.style.top = after.top + 'px'
      }
      const dx = before.left - after.left, dy = before.top - after.top
      if (Math.hypot(dx, dy) < 0.5) {
        if (isLanding) setLanding(null)
        continue
      }
      const cancel = play(row, {transform: [`translate(${dx}px, ${dy}px)`, 'none']}, duration, 'out', () => {
        settling.current.delete(cancel)
        if (isLanding) setLanding(current => current === landing ? null : current)
      })
      settling.current.add(cancel)
    }
  }, [drag, order.ids, landing])

  const settleDrag = useCallback((id?: string) => {
    if (list.current && canAnimate()) {
      const rows = list.current.querySelectorAll<HTMLElement>(rowSelector)
      const positions = new Map(Array.from(rows, row => [row, row.getBoundingClientRect()] as const))
      stopSettling()
      if (!id) setLanding(null)
      for (const [row, bounds] of positions) {
        if (id && rowId(row) === id) {
          setLanding({ id, left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height })
          break
        }
      }
      dropPositions.current = positions
    }
    if (hold.current?.layout) hold.current.layout.row.style.transform = ''
    setDrag(null)
  }, [stopSettling])

  const cancelDrag = useCallback((id: string) => {
    settleDrag(id)
    announce('Reorder canceled. Previous order kept.')
  }, [settleDrag])

  function end() {
    const press = hold.current
    if (!press) return
    window.clearTimeout(press.timer)
    if (press.layout) press.layout.row.style.transform = ''
    hold.current = null
    setDrag(null)
  }

  // A permission change, a remote reorder or a resize invalidates the measured slots.
  const layoutKey = JSON.stringify(visible)
  useLayoutEffect(() => { end() }, [layoutKey, collapsed])
  useEffect(() => {
    // Allow normal touch scrolling until a long press has actually started a drag.
    function touchMove(event: TouchEvent) {
      if (hold.current?.layout && event.cancelable) event.preventDefault()
    }
    function keyDown(event: globalThis.KeyboardEvent) {
      const press = hold.current
      if (!press || (!press.layout && event.key !== 'Escape')) return
      event.preventDefault()
      event.stopPropagation()
      // A shortcut can send several keydowns before the pointer is released.
      if (press.canceled) return
      press.canceled = true
      suppressClick.current = true
      window.clearTimeout(press.timer)
      if (press.layout) cancelDrag(press.layout.floating.id)
    }
    const node = list.current
    node?.addEventListener('touchmove', touchMove, { passive: false })
    window.addEventListener('keydown', keyDown, true)
    window.addEventListener('blur', end)
    window.addEventListener('resize', end)
    return () => {
      window.clearTimeout(hold.current?.timer)
      node?.removeEventListener('touchmove', touchMove)
      window.removeEventListener('keydown', keyDown, true)
      window.removeEventListener('blur', end)
      window.removeEventListener('resize', end)
    }
  }, [cancelDrag])

  function move(id: string, target: string, title: string) {
    const source = visible.indexOf(id), destination = visible.indexOf(target)
    if (source === destination || source < 0 || destination < 0) return
    const next = moveTo(visible, source, destination)
    // Leave hidden entries in their previous slots until access returns.
    let index = 0
    order.save(JSON.stringify(order.ids.map(item => visible.includes(item) ? next[index++] : item)))
    announce(title + ' moved to position ' + (destination + 1) + ' of ' + visible.length)
  }

  const scope = section ? 'within ' + section : 'among the modules'
  function begin(event: PointerEvent<HTMLElement>, id: string) {
    if (!event.isPrimary || event.button !== 0) return
    suppressClick.current = false
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const handle = event.currentTarget
    const pointerId = event.pointerId
    const x = event.clientX, y = event.clientY
    // Capture before the hold delay so drifting off the handle doesn't interrupt the gesture.
    handle.setPointerCapture(pointerId)
    const timer = window.setTimeout(() => {
      const press = hold.current
      if (press?.id !== pointerId || !list.current) return
      press.layout = measure(list.current, id)
      suppressClick.current = true
      const preview = previewAt(press.layout, list.current, press.currentY)
      press.layout.row.style.transform = `translateY(${press.currentY - press.y}px)`
      setDrag(preview)
      announce('Move ' + handle.getAttribute('aria-label') + ' ' + scope + ', then release.')
    }, 450)
    hold.current = {id: pointerId, x, y, currentY: y, timer}
  }

  function pointerMove(event: PointerEvent<HTMLElement>) {
    const press = hold.current
    if (!press || press.id !== event.pointerId || press.canceled) return
    press.currentY = event.clientY
    if (press.layout && list.current) {
      const next = previewAt(press.layout, list.current, press.currentY, drag)
      // Move only the held row between slots. Neighbors update when the target changes.
      press.layout.row.style.transform = `translateY(${press.currentY - press.y}px)`
      if (next !== drag) setDrag(next)
    } else if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 7) {
      // Don't activate on a short drag. A normal vertical swipe still scrolls the drawer.
      suppressClick.current = true
      if (event.pointerType === 'touch' && Math.abs(event.clientY - press.y) > 7) end()
    }
  }

  function pointerUp(event: PointerEvent<HTMLElement>) {
    const press = hold.current
    if (!press || press.id !== event.pointerId) return
    if (!press.canceled && press.layout && list.current) {
      const {target} = previewAt(press.layout, list.current, event.clientY, drag)
      const id = press.layout.floating.id
      if (target === null) cancelDrag(id)
      else {
        settleDrag(id)
        move(id, target, event.currentTarget.getAttribute('aria-label')!)
      }
    }
    end()
  }

  const floating = drag?.floating ?? landing
  return {
    list,
    assist: visible.length > 1 && <>
      <span id={helpId} className="nav-assist">Hold and drag to reorder {section ? 'within this section' : 'modules'}. Press any key while dragging to cancel. With a keyboard, use Alt and the up or down arrow.</span>
      <span className="nav-assist" role="status">{announcement}</span>
    </>,
    slot: (id: string) => floating?.id === id && <div ref={slot} className="nav-drag-slot" aria-hidden="true" style={{height: floating.height}}/>,
    lifted: (id: string) => floating?.id === id ? {
      state: drag ? 'moving' : 'landing',
      style: {left: floating.left, top: floating.top, width: floating.width, height: floating.height},
    } : undefined,
    handle: (id: string) => visible.length < 2 ? undefined : {
      'aria-describedby': helpId,
      onPointerDown: (event: PointerEvent<HTMLElement>) => begin(event, id),
      onPointerMove: pointerMove, onPointerUp: pointerUp, onPointerCancel: end, onLostPointerCapture: end,
      onContextMenu: (event: MouseEvent) => { if (hold.current) event.preventDefault() },
      onClickCapture: (event: MouseEvent) => {
        if (suppressClick.current && event.detail !== 0) {
          event.preventDefault()
          event.stopPropagation()
        }
        suppressClick.current = false
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
        event.preventDefault()
        const target = visible[visible.indexOf(id) + (event.key === 'ArrowUp' ? -1 : 1)]
        if (target) {
          const handle = event.currentTarget
          settleDrag()
          keyboardHandle.current = handle
          move(id, target, handle.getAttribute('aria-label')!)
        }
      },
    },
  }
}
