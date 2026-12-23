import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useOverlayFade } from './OverlayPresence'
import { followPopupAnchor } from './popupAnchor'

// Share placement and dismissal without imposing menu keyboard behavior
// on panels that contain ordinary controls, such as a member list.
export function useActionPanel(anchor:HTMLButtonElement, close:(open:boolean) => void) {
  const menu = useRef<HTMLDivElement>(null)
  const visible = useOverlayFade(menu)
  const dialog = anchor.closest('dialog')
  useLayoutEffect(() => {
    if (!visible) return
    const node = menu.current!
    // Keep the menu inside the modal's focus scope but let it extend past the
    // rounded dialog edge when there is room in the viewport.
    const floating = !!dialog && typeof node.showPopover === 'function'
    if (floating && !node.matches(':popover-open')) {
      node.popover = 'manual'
      node.showPopover()
    }
    const stop = followPopupAnchor(node, anchor, (box, viewport) => {
      const {gap} = viewport
      const frame = floating ? null : dialog
      const bounds = frame?.getBoundingClientRect()
      const x = frame && bounds ? bounds.left + frame.clientLeft : 0
      const y = frame && bounds ? bounds.top + frame.clientTop : 0
      const left = Math.max(viewport.left, x)
      const right = Math.min(viewport.left + viewport.width, frame ? x + frame.clientWidth : Infinity)
      const top = Math.max(viewport.top, y)
      const bottom = Math.min(viewport.top + viewport.height, frame ? y + frame.clientHeight : Infinity)
      const above = box.top - top - gap
      const below = bottom - box.bottom - gap
      node.style.maxWidth = Math.max(0, right - left) + 'px'
      const height = node.scrollHeight + node.offsetHeight - node.clientHeight
      const up = below < height && above > below
      const room = Math.max(0, up ? above : below)
      node.style.left = Math.max(left, Math.min(dialog ? box.left : box.right - node.offsetWidth, right - node.offsetWidth)) - x + 'px'
      node.style.top = (up ? box.top - gap - Math.min(height, room) : box.bottom + gap) - y + 'px'
      node.style.maxHeight = room + 'px'
    })
    function outside(event: Event) {
      const target = event.target as Node
      if (!node.contains(target) && !anchor.contains(target)) close(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      stop()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [anchor, dialog, visible, close])
  return {menu, visible, dialog}
}

export function ActionsMenu({anchor, label, children, close}: {
  anchor:HTMLButtonElement; label:string; children:ReactNode; close:(open:boolean) => void
}) {
  const {menu, visible, dialog} = useActionPanel(anchor,close)
  useLayoutEffect(() => {
    if (visible) menu.current?.querySelector('button')?.focus({preventScroll:true})
  }, [menu, visible])

  function navigate(event: KeyboardEvent) {
    const items = Array.from(menu.current!.querySelectorAll<HTMLButtonElement>('button:enabled'))
    if (!items.length) return
    const index = items.indexOf(event.target as HTMLButtonElement)
    let next: number
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        anchor.focus({preventScroll:true})
        close(false)
        return
      case 'Home': next = 0; break
      case 'End': next = items.length - 1; break
      case 'ArrowDown': next = (index + 1) % items.length; break
      case 'ArrowUp': next = (index + items.length - 1) % items.length; break
      default: return
    }
    event.preventDefault()
    items[next].focus()
  }

  return createPortal(<div ref={menu} role="menu" aria-label={label}
    className={(dialog ? 'skill-actions-menu' : 'message-actions-menu') + ' overlay-scroll'} onKeyDown={navigate}>
    {children}
  </div>, dialog ?? document.body)
}
