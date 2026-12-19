import { useLayoutEffect, type RefObject } from 'react'

export function useChatViewport(ref: RefObject<HTMLElement>, mobile: boolean) {
  // Phone keyboards can cover the bottom of the layout without changing dvh.
  // Keep the composer and its Send button inside the visible part of the chat.
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!mobile || !viewport) return
    const body = ref.current!.closest<HTMLElement>('.work-body')!
    const update = () => {
      const bottom = viewport.scale === 1 ? Math.round(viewport.height + viewport.offsetTop) + 'px' : ''
      if (body.style.getPropertyValue('--chat-viewport-bottom') !== bottom) {
        body.style.setProperty('--chat-viewport-bottom', bottom)
      }
    }
    // Apply the viewport edge in the same event as the on-screen keyboard.
    // The CSS write is deduplicated and does not cause a React render.
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      body.style.removeProperty('--chat-viewport-bottom')
    }
  }, [mobile, ref])
}
