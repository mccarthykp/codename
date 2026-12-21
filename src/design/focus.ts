import { isComposingKey, observeComposition } from './keyboard'
import { useEffect } from 'react'

// Native :focus-visible can follow programmatic focus after a click (notably
// dialog restoration in WebKit). Preserve the browser default until the user
// interacts, and let a keyboard take over immediately after a tap.
export function useFocusModality() {
  useEffect(observeComposition, [])
  useEffect(() => {
    const root = document.documentElement
    function keyboard(event: KeyboardEvent) {
      if (isComposingKey(event) || root.dataset.input === 'keyboard') return
      const key = event.key
      if (key !== 'Tab' && key !== 'Escape') {
        if (!['Enter',' ','Home','End','PageUp','PageDown'].includes(key) && !key.startsWith('Arrow')) return
        // Up and Down can transfer focus from a search field to menu results.
        // Typing spaces or moving the caret should leave the field unchanged.
        const field = event.target
        if (field instanceof HTMLElement && (field.isContentEditable || field instanceof HTMLTextAreaElement)) return
        if (field instanceof HTMLInputElement && field.selectionStart !== null && key !== 'ArrowDown' && key !== 'ArrowUp') return
      }
      root.dataset.input = 'keyboard'
    }
    function pointer() {
      if (root.dataset.input !== 'pointer') root.dataset.input = 'pointer'
    }
    document.addEventListener('keydown', keyboard, true)
    document.addEventListener('pointerdown', pointer, true)
    return () => {
      document.removeEventListener('keydown', keyboard, true)
      document.removeEventListener('pointerdown', pointer, true)
      delete root.dataset.input
    }
  }, [])
}

export const keyboardInput = () => document.documentElement.dataset.input === 'keyboard'

// Set the native autofocus target before showModal. React's autoFocus can run
// while a dialog is still hidden, allowing the close button to receive focus.
export function showDialog(dialog: HTMLDialogElement) {
  const initial = dialog.querySelector<HTMLElement>('[data-initial-focus]') ?? dialog.querySelector('h2')
  if (initial) initial.autofocus = true
  dialog.showModal()
}
