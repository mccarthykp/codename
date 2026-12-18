// Measure against the visible viewport, including changes made by a phone keyboard.
// The draft wrapper also changes size during line additions and removals.
export function followPopupAnchor(root: HTMLElement, anchor: HTMLElement | Range,
  place: (box: DOMRect, bounds: {left:number; top:number; width:number; height:number; gap:number}) => void) {
  const style = getComputedStyle(root)
  const edge = parseFloat(style.getPropertyValue('--menu-edge-space'))
  const gap = parseFloat(style.getPropertyValue('--menu-padding'))
  const viewport = window.visualViewport
  function position() {
    place(anchor.getBoundingClientRect(), {
      left:(viewport?.offsetLeft ?? 0) + edge,
      top:(viewport?.offsetTop ?? 0) + edge,
      width:(viewport?.width ?? window.innerWidth) - 2 * edge,
      height:(viewport?.height ?? window.innerHeight) - 2 * edge,
      gap,
    })
  }
  const element = anchor instanceof Range ? anchor.startContainer.parentElement : anchor
  const container = element?.closest('.composer-draft, .composer-card, .chat-saved, .topbar-controls')
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null
  if (container) resize?.observe(container)
  let frame = 0
  function schedule(event: Event) {
    if (event.target instanceof Node && root.contains(event.target)) return
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; position() })
  }
  position()
  const events = new AbortController()
  const options = {signal:events.signal, passive:true}
  window.addEventListener('resize', schedule, options)
  window.addEventListener('scroll', schedule, {...options, capture:true})
  viewport?.addEventListener('resize', schedule, options)
  viewport?.addEventListener('scroll', schedule, options)
  return () => { events.abort(); resize?.disconnect(); cancelAnimationFrame(frame) }
}
