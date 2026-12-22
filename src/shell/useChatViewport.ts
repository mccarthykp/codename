import { useLayoutEffect, type RefObject } from 'react'

export function useChatViewport(ref: RefObject<HTMLElement> | null, mobile: boolean) {
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!ref || !viewport || (!mobile && !window.matchMedia('(pointer:coarse) and (hover:none)').matches)) return
    const body = ref.current!.closest<HTMLElement>('.work-body')
    if (!body) return
    let frame = 0
    let settleUntil = 0

    const measure = () => {
      const { height, offsetTop, scale } = viewport
      if (height <= 0) return
      // Safari can pan the viewport to reveal the caret. Panning must move
      // the whole pane, never resize the conversation or its composer.
      const zoomed = Math.abs(scale - 1) > .001
      const size = zoomed ? '' : height + 'px'
      const top = zoomed ? '' : offsetTop + 'px'
      if (body.style.getPropertyValue('--chat-viewport-height') !== size) {
        body.style.setProperty('--chat-viewport-height', size)
      }
      if (body.style.getPropertyValue('--chat-viewport-top') !== top) {
        body.style.setProperty('--chat-viewport-top', top)
      }
    }

    function tick(now: number) {
      measure()
      frame = now < settleUntil ? requestAnimationFrame(tick) : 0
    }

    // WebKit may report focus, resize and pan in separate frames, with no
    // event for the last adjustment. Stop sampling once the keyboard settles.
    function schedule(event: Event) {
      const focus = event.type === 'focusin' || event.type === 'focusout'
      if (focus && !(event.target instanceof HTMLElement && event.target.matches('input, textarea, [contenteditable=true]'))) return
      const duration = focus ? 500 : 80
      settleUntil = Math.max(settleUntil, performance.now() + duration)
      if (!frame) frame = requestAnimationFrame(tick)
    }

    measure()
    body.addEventListener('focusin', schedule)
    body.addEventListener('focusout', schedule)
    viewport.addEventListener('resize', schedule)
    viewport.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    window.addEventListener('pageshow', schedule)
    return () => {
      cancelAnimationFrame(frame)
      body.removeEventListener('focusin', schedule)
      body.removeEventListener('focusout', schedule)
      viewport.removeEventListener('resize', schedule)
      viewport.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('pageshow', schedule)
      body.style.removeProperty('--chat-viewport-height')
      body.style.removeProperty('--chat-viewport-top')
    }
  }, [mobile, ref])
}
