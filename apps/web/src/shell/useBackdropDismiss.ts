import { useRef, type MouseEvent } from 'react'

function onBackdrop(event: MouseEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget
  if (event.target !== dialog || dialog.querySelector('dialog[open]')) return false
  const bounds = dialog.getBoundingClientRect()
  return event.clientX < bounds.left || event.clientX >= bounds.right ||
    event.clientY < bounds.top || event.clientY >= bounds.bottom
}

// Only a click starting and ending on this dialog's own backdrop may dismiss it.
// Confirmation dialogs opt out, including when nested inside settings.
export function useBackdropDismiss(dismiss?: () => void) {
  const startedOutside = useRef(false)
  return {
    onPointerDown(event: MouseEvent<HTMLDialogElement>) {
      startedOutside.current = Boolean(dismiss) && onBackdrop(event)
    },
    onClick(event: MouseEvent<HTMLDialogElement>) {
      const outside = startedOutside.current && onBackdrop(event)
      startedOutside.current = false
      if (outside) dismiss?.()
    },
  }
}
