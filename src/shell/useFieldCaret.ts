import { useEffect } from 'react'

// The field's own wrapper keeps the foreground caret inside scroll areas and
// dialogs. Native placeholders handle empty values, including paste and clear.
export function useFieldCaret() {
  // Text inputs match :focus-visible even after a tap. Reserve the keyboard
  // ring for actual keyboard navigation, including external tablet keyboards.
  useEffect(() => {
    const root = document.documentElement
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Tab') root.dataset.keyboard = ''
    }
    const pointer = () => { delete root.dataset.keyboard }
    document.addEventListener('keydown', keys, true)
    document.addEventListener('pointerdown', pointer, true)
    return () => {
      document.removeEventListener('keydown', keys, true)
      document.removeEventListener('pointerdown', pointer, true)
      pointer()
    }
  }, [])

  useEffect(() => {
    if (CSS.supports('caret-width', '2px') || !CSS.supports('selector(:has(*))') ||
        typeof ResizeObserver === 'undefined') return
    const mirror = document.createElement('div')
    mirror.setAttribute('aria-hidden', 'true')
    mirror.style.cssText = 'position:fixed;inset:0 auto auto 0;visibility:hidden;pointer-events:none;contain:layout style'
    // Reuse the measurement nodes while typing or scrolling. Leave no field
    // contents in the hidden mirror between measurements.
    const text = document.createTextNode('')
    const range = document.createRange()
    mirror.append(text)
    const observer = new ResizeObserver(schedule)
    // Clearing a controlled textarea after send can move the selection without
    // an input or selectionchange event. React also resets its text node.
    const reset = new MutationObserver(() => {
      if (field?.value === '') schedule()
    })
    let field: HTMLInputElement | HTMLTextAreaElement | null = null
    let host: HTMLElement | null = null
    let frame = 0

    function update() {
      frame = 0
      if (!field || !host) return
      if (!field.isConnected || field.parentElement !== host) return clear()
      // Number and email editors expose no selection range. Their insertion
      // point is known only while empty, so defer to the native caret on input.
      const empty = field.matches(':placeholder-shown')
      const start = empty ? 0 : field.selectionStart
      if (start === null || (!empty && start !== field.selectionEnd) ||
          !field.clientWidth || field.offsetParent !== host) {
        field.removeAttribute('data-caret')
        return
      }

      const multiline = field instanceof HTMLTextAreaElement
      const style = getComputedStyle(field)
      const left = parseFloat(style.paddingLeft)
      const top = parseFloat(style.paddingTop)
      // Some input editors include padding in clientLeft/clientTop. Use the
      // CSS border widths so the text inset is counted exactly once.
      const borderX = parseFloat(style.borderLeftWidth)
      const borderY = parseFloat(style.borderTopWidth)
      const fieldWidth = multiline ? field.clientWidth : field.offsetWidth - borderX - parseFloat(style.borderRightWidth)
      const width = fieldWidth - left - parseFloat(style.paddingRight)
      const height = multiline ? field.clientHeight : field.offsetHeight - borderY - parseFloat(style.borderBottomWidth)
      const scrollX = field.scrollLeft, scrollY = field.scrollTop
      const originX = field.offsetLeft + borderX
      const originY = field.offsetTop + borderY
      Object.assign(mirror.style, {
        fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
        letterSpacing: style.letterSpacing, lineHeight: style.lineHeight, direction: style.direction,
        whiteSpace: multiline ? 'pre-wrap' : 'pre', overflowWrap: style.overflowWrap, width: width + 'px',
      })
      // Measure a collapsed range without splitting a word at the insertion point.
      text.data = field.value + '\u200b'
      range.setStart(text, start)
      range.collapse(true)
      const rect = range.getBoundingClientRect()
      text.data = ''
      if (!rect.height) return field.removeAttribute('data-caret')
      const x = Math.min(fieldWidth - 2, left + rect.left - scrollX)
      const y = multiline ? top + rect.top - scrollY : (height - rect.height) / 2
      const visibleTop = Math.max(0, y)
      const visibleHeight = Math.min(height, y + rect.height) - visibleTop
      if (x < 0 || visibleHeight <= 0) return field.removeAttribute('data-caret')
      host.style.setProperty('--caret-x', Math.round(originX + x) + 'px')
      host.style.setProperty('--caret-y', Math.round(originY + visibleTop) + 'px')
      host.style.setProperty('--caret-height', Math.round(visibleHeight) + 'px')
      if (!field.hasAttribute('data-caret')) field.setAttribute('data-caret', '')
    }
    function schedule() {
      if (field && !frame) frame = requestAnimationFrame(update)
    }
    function clear() {
      cancelAnimationFrame(frame)
      frame = 0
      observer.disconnect()
      reset.disconnect()
      mirror.remove()
      field?.removeAttribute('data-caret')
      host?.removeAttribute('data-caret-host')
      for (const property of ['--caret-x', '--caret-y', '--caret-height']) host?.style.removeProperty(property)
      field = null
      host = null
    }
    function focus() {
      clear()
      const el = document.activeElement
      if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) ||
          el.type === 'password' || el.readOnly || !el.parentElement ||
          (el.selectionStart === null && !el.placeholder)) return
      field = el
      host = el.parentElement
      host.setAttribute('data-caret-host', '')
      document.body.append(mirror)
      observer.observe(host)
      observer.observe(el)
      if (el instanceof HTMLTextAreaElement) reset.observe(el, {childList:true})
      schedule()
    }

    const controller = new AbortController()
    const options = {capture: true, signal: controller.signal}
    document.addEventListener('focusin', focus, options)
    document.addEventListener('focusout', clear, options)
    document.addEventListener('compositionstart', clear, options)
    document.addEventListener('compositionend', focus, options)
    document.addEventListener('selectionchange', schedule, options)
    document.addEventListener('input', schedule, options)
    document.addEventListener('scroll', event => { if (event.target === field) schedule() }, options)
    return () => { controller.abort(); clear() }
  }, [])
}
