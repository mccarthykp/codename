// Safari can keep panning a scrolled document after overflow is hidden. Cancel
// only gestures the drawer cannot consume, leaving native momentum and zoom intact.
export function lockDrawerScroll(top: number) {
  let touchY = 0
  function start(event: TouchEvent) {
    touchY = event.touches[0].clientY
  }
  function guard(event: TouchEvent | WheelEvent, delta: number) {
    const target = event.target instanceof Element ? event.target : null
    if (!event.cancelable || target?.closest('dialog[open]')) return
    const scroller = target?.closest<HTMLElement>('.sidebar .nav-panel, .account-menu .overlay-scroll')
    if (scroller && getComputedStyle(scroller).overflowY !== 'hidden') {
      const remaining = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
      if (delta > 0 ? remaining > 0 : scroller.scrollTop > 0) return
    }
    event.preventDefault()
  }
  function move(event: TouchEvent) {
    if (event.touches.length !== 1) return
    const next = event.touches[0].clientY
    guard(event, touchY - next)
    touchY = next
  }
  function wheel(event: WheelEvent) {
    if (!event.ctrlKey) guard(event, event.deltaY)
  }
  // Catch momentum already in progress when the drawer opened. Settings
  // temporarily owns the document and restores the workspace on exit.
  function restore() {
    if (window.scrollY !== top && !document.querySelector('.settings-dialog[open]')) window.scrollTo(0, top)
  }
  document.addEventListener('touchstart', start, {passive: true})
  document.addEventListener('touchmove', move, {passive: false})
  document.addEventListener('wheel', wheel, {passive: false})
  document.addEventListener('scroll', restore)
  return () => {
    document.removeEventListener('touchstart', start)
    document.removeEventListener('touchmove', move)
    document.removeEventListener('wheel', wheel)
    document.removeEventListener('scroll', restore)
    restore()
  }
}
