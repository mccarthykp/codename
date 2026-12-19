// Measure against the visible viewport, including changes made by a phone keyboard.
// The draft wrapper also changes size during line additions and removals.
export function followPopupAnchor(root: HTMLElement, anchor: HTMLElement | Range | {readonly current:HTMLElement | null},
  place: (box: DOMRect, bounds: {left:number; top:number; width:number; height:number; gap:number}) => void) {
  const style = getComputedStyle(root)
  const edge = parseFloat(style.getPropertyValue('--menu-edge-space'))
  const gap = parseFloat(style.getPropertyValue('--menu-padding'))
  const viewport = window.visualViewport
  // A reaction button can move from the timestamp to the reactions row.
  // Resolve its current node on scroll or resize without reopening the picker.
  const target = () => 'current' in anchor ? anchor.current : anchor
  let positionedAt = target()
  function position() {
    const node = target()
    if (!node) return
    positionedAt = node
    // Safe insets change when the device rotates with a picker still open.
    const left = edge + parseFloat(style.getPropertyValue('--safe-left'))
    const top = edge + parseFloat(style.getPropertyValue('--safe-top'))
    const right = edge + parseFloat(style.getPropertyValue('--safe-right'))
    const bottom = edge + parseFloat(style.getPropertyValue('--safe-bottom'))
    place(node.getBoundingClientRect(), {
      left:(viewport?.offsetLeft ?? 0) + left,
      top:(viewport?.offsetTop ?? 0) + top,
      width:(viewport?.width ?? window.innerWidth) - left - right,
      height:(viewport?.height ?? window.innerHeight) - top - bottom,
      gap,
    })
  }
  const element = positionedAt instanceof Range ? positionedAt.startContainer.parentElement : positionedAt
  const container = element?.closest('.composer-draft, .composer-card, .chat-saved, .topbar-controls, .relay-search')
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null
  if (container) resize?.observe(container)
  if (anchor instanceof Range) {
    const chat = container?.closest('.agent-chat')
    if (chat) resize?.observe(chat)
  }
  let frame = 0
  function schedule(event: Event) {
    if (event.target instanceof Node && root.contains(event.target)) return
    // WebKit can scroll the log when the trigger changes rows. Keep the open
    // picker still until a viewport change places it against its new trigger.
    if (event.target instanceof Element && positionedAt !== target()) return
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; position() })
  }
  position()
  const events = new AbortController()
  const options = {signal:events.signal, passive:true}
  window.addEventListener('resize', schedule, options)
  // A mobile menu locks the underlying conversation. Its remaining scroll
  // events come from the reply bar settling, not from the reader.
  const log = element?.closest('.thread-log')
  if (!log || getComputedStyle(log).overflowY !== 'hidden') {
    window.addEventListener('scroll', schedule, {...options, capture:true})
  }
  viewport?.addEventListener('resize', schedule, options)
  viewport?.addEventListener('scroll', schedule, options)
  return () => { events.abort(); resize?.disconnect(); cancelAnimationFrame(frame) }
}
