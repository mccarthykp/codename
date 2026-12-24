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

    const tick = (now: number) => {
      frame = 0
      body.removeAttribute('data-chat-blur')
      const field = document.activeElement
      if (!field?.matches(':read-write') || !body.contains(field)) return
      measure()
      if (now < settleUntil) frame = requestAnimationFrame(tick)
    }

    // A phone can dismiss its keyboard without blurring the editor. Follow
    // the same settling window for resize and pan as for initial focus,
    // since WebKit may omit the event for the last adjustment.
    const schedule = (event: Event) => {
      if (event.type === 'focusin' || event.type === 'focusout') {
        if (!(event.target instanceof HTMLElement && event.target.matches(':read-write'))) return
        if (event.type === 'focusin') measure()
        // A tap blurs the editor before click. Keep its target under the
        // finger through that event sequence, then restore before paint.
        else body.setAttribute('data-chat-blur', '')
      }
      settleUntil = performance.now() + 500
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
      body.removeAttribute('data-chat-blur')
      viewport.removeEventListener('resize', schedule)
      viewport.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('pageshow', schedule)
      body.style.removeProperty('--chat-viewport-height')
      body.style.removeProperty('--chat-viewport-top')
    }
  }, [mobile, ref])
}
