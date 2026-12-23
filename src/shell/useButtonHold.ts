import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

// A hold opens the secondary action. Ignore the compatibility click on
// release, but allow keyboard activation and a subsequent normal tap.
export function useButtonHold(activate:() => void, secondary:(button:HTMLButtonElement) => void) {
  const start = useRef<{x:number; y:number; timer:number}>()
  const held = useRef(false)
  function cancel() {
    window.clearTimeout(start.current?.timer)
    start.current = undefined
  }
  useEffect(() => cancel, [])
  function reveal(button:HTMLButtonElement) {
    cancel()
    if (held.current) return
    held.current = true
    secondary(button)
  }
  return {
    onPointerDown(event:PointerEvent<HTMLButtonElement>) {
      held.current = false
      cancel()
      if (!event.isPrimary || event.pointerType === 'mouse') return
      const button = event.currentTarget
      start.current = {x:event.clientX,y:event.clientY,timer:window.setTimeout(() => reveal(button),420)}
    },
    onPointerMove(event:PointerEvent<HTMLButtonElement>) {
      const point = start.current
      if (point && Math.hypot(event.clientX - point.x,event.clientY - point.y) > 10) cancel()
    },
    onPointerLeave:cancel, onPointerUp:cancel, onPointerCancel:cancel,
    onContextMenu(event:MouseEvent<HTMLButtonElement>) {
      event.preventDefault()
      reveal(event.currentTarget)
    },
    onClick(event:MouseEvent<HTMLButtonElement>) {
      if (held.current && event.detail) { held.current = false; return }
      activate()
    },
  }
}
