// Track the actual composition target as well as the keyboard event flag.
// Some virtual keyboards omit the flag during an active composition.
let composing:EventTarget | null = null
let committing:EventTarget | null = null

export function observeComposition() {
  const events = new AbortController()
  const options = {capture:true, signal:events.signal}
  let frame = 0
  function reset() {
    cancelAnimationFrame(frame)
    composing = committing = null
  }
  document.addEventListener('compositionstart', event => {
    reset()
    composing = event.target
  }, options)
  document.addEventListener('compositionend', event => {
    reset()
    // An IME can report its confirming Enter immediately after compositionend.
    // Scope this to the same control and commit frame, without waiting for keyup.
    committing = event.target
    frame = requestAnimationFrame(() => { committing = null })
  }, options)
  document.addEventListener('focusout', reset, options)
  window.addEventListener('blur', reset, options)
  return () => {
    events.abort()
    reset()
  }
}

export function isComposingKey(event:KeyboardEvent) {
  return event.isComposing || event.key === 'Process' || event.key === 'Dead' || event.key === 'Unidentified' ||
    (event.target !== null && (event.target === composing || (event.key === 'Enter' && event.target === committing)))
}
