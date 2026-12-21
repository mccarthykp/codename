import { memo, Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { canAnimate, moduleNavigation, play, seconds, useMotionClasses } from './motion'
import { ChevronRight } from 'lucide-react'
import { subscribeRelay } from './relayClient'
import { AgentLabel } from './AgentLabel'
import { useShortcut } from './KeyBindings'
import { modules, workspacePath, type WorkspaceModule } from './modules'

function readOrder(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? [...new Set(saved.filter((id): id is string => typeof id === 'string').map(workspacePath))] : []
  } catch { return [] }
}

function readCollapsed(key: string) {
  try { return localStorage.getItem(key) === 'true' }
  catch { return false }
}

function orderedPaths(group: string | null, saved: string[]) {
  const paths = modules.filter(m => m.group === group)
    .sort((a, b) => a.title.localeCompare(b.title, 'en')).map(m => m.path)
  return [...saved.filter(path => paths.includes(path)), ...paths.filter(path => !saved.includes(path))]
}

interface Props {
  group: string | null
  userId: string
  items: WorkspaceModule[]
  messageCount: () => number
  active: string
  mobile: boolean
  railHost: HTMLDivElement | null
  onNavigate: () => void
}

type Slot = { path: string; top: number; height: number }
type FloatingRow = { path: string; left: number; top: number; width: number; height: number }
type DragLayout = { slots: Slot[]; source: number; floating: FloatingRow; link: HTMLAnchorElement }
type Hold = {
  id: number; path: string; x: number; y: number; currentY: number; timer: number; canceled?: boolean
  layout?: DragLayout
}
type Preview = { floating: FloatingRow; target: string | null; offsets: Record<string, number> }

// Hit-test the resting slots so moving a neighbor never changes the target under the pointer.
function previewAt(layout: DragLayout, bounds: DOMRect, y: number, previous?: Preview | null): Preview {
  const { slots, source, floating } = layout
  const held = slots[source]
  // Sideways movement never changes the drop target, even beyond the sidebar.
  if (y < bounds.top || y > bounds.bottom) {
    return previous?.target === null ? previous : { floating, target: null, offsets: {} }
  }
  const pointerY = y - bounds.top
  const destination = slots.findIndex((slot, index) => {
    const next = slots[index + 1]
    return !next || pointerY < (slot.top + slot.height / 2 + next.top + next.height / 2) / 2
  })
  if (previous?.target === slots[destination].path) return previous
  const offsets: Record<string, number> = { [held.path]: slots[destination].top - held.top }
  for (let index = Math.min(source, destination); index <= Math.max(source, destination); index++) {
    if (index === source) continue
    const neighbor = slots[index]
    const step = destination < source ? 1 : -1
    offsets[neighbor.path] = slots[index + step].top - neighbor.top
  }
  return { floating, target: slots[destination].path, offsets }
}

function MessageCount({read}: {read: () => number}) {
  const count = useSyncExternalStore(subscribeRelay, read)
  return count > 0 ? <span className="message-count" role="status" aria-label={count + ' unread messages'}>{count}</span> : null
}

export const NavigationGroup = memo(function NavigationGroup({ group, userId, items, active, railHost, onNavigate, messageCount, mobile }: Props) {
  const messagesKey = useShortcut('messages')
  const agentKey = useShortcut('agent')
  const label = group ?? 'Shortcuts'
  const key = 'codename.navigation.v1.' + userId + '.' + label
  const [saved, setSaved] = useState(() => readOrder(key))
  const collapseKey = key + '.collapsed'
  const [collapsed, setCollapsed] = useState(() => group !== null && readCollapsed(collapseKey))
  const collapsedIntent = useRef(collapsed)
  const linksId = useId()
  const [drag, setDrag] = useState<Preview | null>(null)
  const [landing, setLanding] = useState<FloatingRow | null>(null)
  const slot = useRef<HTMLDivElement>(null)
  const [announcement, announce] = useState('')
  const helpId = useId()
  const section = useRef<HTMLElement>(null)
  useMotionClasses(section, {'module-closed': collapsed}, moduleNavigation, '--disclosure-duration-ms')
  const list = useRef<HTMLDivElement>(null)
  const hold = useRef<Hold | null>(null)
  const dropPositions = useRef<Map<HTMLAnchorElement, DOMRect> | null>(null)
  const suppressClick = useRef(false)
  const paths = useMemo(() => orderedPaths(group, saved), [group, saved])
  const tabs = paths.flatMap(path => items.filter(item => item.path === path))
  const visible = tabs.map(item => item.path)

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
    const changes = Array.from(list.current.querySelectorAll<HTMLElement>('[data-nav-path], .nav-drag-slot')).flatMap(row => {
      if (row.dataset.navPath === drag.floating.path) return []
      const offset = drag.offsets[row.dataset.navPath ?? drag.floating.path] ?? 0
      const prior = rows.get(row)
      if ((prior?.offset ?? 0) === offset) return []
      return [{ row, offset, prior, from: getComputedStyle(row).transform }]
    })
    const duration = seconds(list.current, '--reorder-duration-ms')
    for (const { row, offset, prior, from } of changes) {
      prior?.cancel?.()
      const to = offset ? `translateY(${offset}px)` : 'none'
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
    const duration = seconds(section.current!, '--reorder-duration-ms')
    const moves = Array.from(positions, ([row, before]) => {
      const isLanding = landing?.path === row.dataset.navPath && slot.current !== null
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
  }, [drag, saved, landing])

  const settleDrag = useCallback((path?: string) => {
    if (list.current && canAnimate()) {
      const rows = list.current.querySelectorAll<HTMLAnchorElement>('[data-nav-path]')
      const positions = new Map(Array.from(rows, row => [row, row.getBoundingClientRect()] as const))
      stopSettling()
      if (!path) setLanding(null)
      for (const [row, bounds] of positions) {
        if (path && row.dataset.navPath === path) {
          setLanding({ path, left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height })
          break
        }
      }
      dropPositions.current = positions
    }
    if (hold.current?.layout) hold.current.layout.link.style.transform = ''
    setDrag(null)
  }, [stopSettling])

  const cancelDrag = useCallback((path: string) => {
    settleDrag(path)
    announce('Reorder canceled. Previous order kept.')
  }, [settleDrag])

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === collapseKey || event.key === null) end()
      if (event.key === key || event.key === null) setSaved(readOrder(key))
      if (group !== null && (event.key === collapseKey || event.key === null)) applyCollapsed(readCollapsed(collapseKey))
    }
    // Allow normal touch scrolling until a long press has actually started a drag.
    function touchMove(event: TouchEvent) {
      if (hold.current?.layout && event.cancelable) event.preventDefault()
    }
    function keyDown(event: KeyboardEvent) {
      const press = hold.current
      if (!press?.layout) return
      event.preventDefault()
      event.stopPropagation()
      // A shortcut can send several keydowns before the pointer is released.
      if (press.canceled) return
      press.canceled = true
      cancelDrag(press.path)
    }
    const node = section.current
    node?.addEventListener('touchmove', touchMove, { passive: false })
    window.addEventListener('keydown', keyDown, true)
    window.addEventListener('storage', sync)
    return () => {
      window.clearTimeout(hold.current?.timer)
      node?.removeEventListener('touchmove', touchMove)
      window.removeEventListener('keydown', keyDown, true)
      window.removeEventListener('storage', sync)
    }
  }, [key, collapseKey, group, cancelDrag])

  function applyCollapsed(value: boolean) {
    collapsedIntent.current = value
    setCollapsed(value)
  }

  function toggleSection() {
    const next = !collapsedIntent.current
    applyCollapsed(next)
    try { localStorage.setItem(collapseKey, String(next)) } catch { /* Use the in-memory preference. */ }
  }

  function move(path: string, target: string) {
    if (path === target || !visible.includes(path) || !visible.includes(target)) return
    const next = paths.slice()
    const destination = next.indexOf(target)
    next.splice(next.indexOf(path), 1)
    next.splice(destination, 0, path)
    setSaved(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep this view usable without storage. */ }
    const title = items.find(item => item.path === path)?.title
    announce(title + ' moved to position ' + (visible.indexOf(target) + 1) + ' of ' + visible.length)
  }

  function end() {
    window.clearTimeout(hold.current?.timer)
    if (hold.current?.layout) hold.current.layout.link.style.transform = ''
    hold.current = null
    setDrag(null)
  }

  function begin(event: PointerEvent<HTMLAnchorElement>, path: string) {
    if (!event.isPrimary || event.button !== 0) return
    suppressClick.current = false
    if (visible.length < 2 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const link = event.currentTarget
    const id = event.pointerId
    const x = event.clientX, y = event.clientY
    // Capture before the hold delay so drifting off the link doesn't interrupt the gesture.
    link.setPointerCapture(id)
    const timer = window.setTimeout(() => {
      const press = hold.current
      if (press?.id !== id || !list.current) return
      const listBounds = list.current.getBoundingClientRect()
      const slots = Array.from(list.current.querySelectorAll<HTMLAnchorElement>('[data-nav-path]'), row => {
        const bounds = row.getBoundingClientRect()
        return { path: row.dataset.navPath!, top: bounds.top - listBounds.top, height: bounds.height }
      })
      const {left, top, width, height} = link.getBoundingClientRect()
      press.layout = { slots, source: slots.findIndex(slot => slot.path === path), link,
        floating: {path, left, top, width, height} }
      suppressClick.current = true
      link.style.transform = `translateY(${press.currentY - press.y}px)`
      setDrag(previewAt(press.layout, listBounds, press.currentY))
      announce('Move ' + link.getAttribute('aria-label') + ' within ' + label + ', then release.')
    }, 450)
    hold.current = { id, path, x, y, currentY: y, timer }
  }

  // The rail uses this group's live order even when the expanded section is folded.
  const shortcuts = railHost && createPortal(
    <div className="rail-group" role="group" aria-label={label}>
      {tabs.map(({path, title, icon: Icon}) =>
        <a key={path} href={'#' + path} data-tooltip="right" aria-label={title} aria-keyshortcuts={path === 'relay' ? messagesKey : undefined}
          aria-current={active === path ? 'page' : undefined}>
          <Icon size={16} strokeWidth={1.7} aria-hidden="true"/>
          {path === 'relay' && <MessageCount read={messageCount}/>}
        </a>)}
    </div>, railHost)

  return <>{shortcuts}<section ref={section} className="nav-group" aria-label={label} role={group === null ? 'group' : undefined}
    onPointerMove={event => {
      const press = hold.current
      if (!press || press.id !== event.pointerId) return
      if (press.canceled) return
      press.currentY = event.clientY
      if (press.layout && list.current) {
        const next = previewAt(press.layout, list.current.getBoundingClientRect(), press.currentY, drag)
        // Move only the held row between slots. Neighbors update when the target changes.
        press.layout.link.style.transform = `translateY(${press.currentY - press.y}px)`
        if (next !== drag) setDrag(next)
      } else if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 7) {
        // Don't navigate on a short drag. A normal vertical swipe still scrolls the drawer.
        suppressClick.current = true
        if (event.pointerType === 'touch' && Math.abs(event.clientY - press.y) > 7) end()
      }
    }}
    onPointerUp={event => {
      const press = hold.current
      if (!press || press.id !== event.pointerId) return
      const preview = !press.canceled && press.layout && list.current &&
        previewAt(press.layout, list.current.getBoundingClientRect(), event.clientY, drag)
      if (preview) {
        if (preview.target === null) cancelDrag(press.path)
        else {
          settleDrag(press.path)
          move(press.path, preview.target)
        }
      }
      end()
    }}
    onPointerCancel={end} onLostPointerCapture={end}
    onKeyDown={event => {
      if (event.key === 'Escape' && hold.current) {
        event.stopPropagation()
        end()
      }
    }}>
    {group !== null && <h2><button type="button" className="nav-disclosure" aria-label={group} aria-expanded={!collapsed}
      aria-controls={linksId} onClick={toggleSection}>
      <span className="icon-label">{group}</span><ChevronRight size={12} aria-hidden="true"/>
    </button></h2>}
    <span id={helpId} className="nav-assist">Hold and drag to reorder within this section. Press any key while dragging to cancel. With a keyboard, use Alt and the up or down arrow.</span>
    <span className="nav-assist" role="status">{announcement}</span>
    <div className="nav-section-body" id={linksId} aria-hidden={collapsed}
      ref={node => node?.toggleAttribute('inert', collapsed)}>
    <div ref={list} className="nav-section-links">
    {tabs.map(({path, title, icon: Icon}, index) => {
      const floating = drag?.floating ?? landing
      const lifted = floating?.path === path ? floating : null
      return <Fragment key={path}>
        {lifted && <div ref={slot} className="nav-drag-slot" aria-hidden="true"
          style={{ height: lifted.height }}/>}
      <a href={'#' + path} data-nav-path={path}
        aria-keyshortcuts={path === 'relay' ? messagesKey : mobile && path === 'agent' ? agentKey : undefined}
        style={lifted ? { left: lifted.left, top: lifted.top, width: lifted.width, height: lifted.height }
          : undefined}
        className={'nav-link' + (active === path ? ' active' : '') + (lifted ? (drag ? ' floating moving' : ' floating') : '')}
        aria-label={title} tabIndex={collapsed ? -1 : undefined} aria-current={active === path ? 'page' : undefined}
        aria-describedby={visible.length > 1 ? helpId : undefined} draggable={false}
        onPointerDown={event => begin(event, path)}
        onContextMenu={event => { if (hold.current) event.preventDefault() }}
        onKeyDown={event => {
          if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
          event.preventDefault()
          const target = visible[index + (event.key === 'ArrowUp' ? -1 : 1)]
          if (target) {
            settleDrag()
            move(path, target)
            requestAnimationFrame(() => section.current?.querySelector<HTMLElement>('[data-nav-path="' + path + '"]')?.focus())
          }
        }}
        onClick={event => {
          if (suppressClick.current && event.detail !== 0) event.preventDefault()
          else onNavigate()
          suppressClick.current = false
        }}>
        <Icon size={19} strokeWidth={1.7}/>
        {path === 'agent' ? <AgentLabel/> : <span className="icon-label">{title}</span>}
        {path === 'relay' && <MessageCount read={messageCount}/>}
      </a></Fragment>
    })}
    </div></div>
  </section></>
})
