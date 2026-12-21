import { useState, type PointerEvent } from 'react'

// Touch browsers can defer :active until tap recognition. Show feedback on
// contact, but leave scrolling, cancellation and click activation native.
export function useTouchPress() {
  const [pressed, setPressed] = useState(false)
  function update(event: PointerEvent) {
    if (event.isPrimary && event.pointerType === 'touch') setPressed(event.type === 'pointerdown')
  }
  return {
    'data-touch-pressed': pressed || undefined,
    onPointerDown: update, onPointerUp: update, onPointerCancel: update, onPointerLeave: update,
  }
}
