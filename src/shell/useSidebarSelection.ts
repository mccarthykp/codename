import { useLayoutEffect, useRef, type RefObject } from 'react'
import { takeAgentField } from './AgentIcon'
import { forEachAgentDot } from './agentParticles'
import { canAnimate, motionPreference, seconds } from './motion'

type Layout = 'expanded' | 'compact' | 'mobile'
type TabSelection = {
  path: string
  layout: Layout
  userId: string
  position?: { top: number; opacity: number }
  cancel?: () => void
}

function ease(t: number) {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

// Fractions of --agent-stream-ms. Every cell starts to fill on arrival.
const flight = .34
const sweep = .39
const stagger = .065
const lastArrival = flight + sweep + stagger
const resolve = 1 - lastArrival

// The short-lived stream only covers the strip between the two tabs. The
// existing Agent field owns the steady state, hover and pointer displacement.
function agentStream(sidebar: HTMLElement, source: HTMLElement, target: HTMLElement,
  bounds: DOMRect, from: DOMRect, to: DOMRect) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof Path2D === 'undefined' || !Path2D.prototype.roundRect) return
  const scale = Math.min(devicePixelRatio, 2)
  const {width, height} = to
  const rail = width === height
  const style = getComputedStyle(target)
  const selected = style.backgroundColor
  const label = target.querySelector<HTMLElement>('.icon-label')
  const labelBounds = label?.getBoundingClientRect()
  const labelCenter = labelBounds ? labelBounds.left - to.left + labelBounds.width / 2 : 0
  const icon = target.querySelector('svg')?.getBoundingClientRect()
  const iconCenter = icon ? icon.left - to.left + icon.width / 2 : width / 2
  const corner = rail ? height / 2 : parseFloat(style.borderTopLeftRadius)
  const field = takeAgentField(source)
  const origins: { x: number; y: number; r: number }[] = []
  if (field?.painted) {
    forEachAgentDot(field.width, field.height, field.scale, field.curve, field.painted,
      (i, x, y, r) => { origins[i] = { x, y, r } })
  }

  // Carry over dots displaced just outside the tab by a moving pointer.
  const padding = field?.padding ?? 0
  const top = Math.min(from.top - padding, to.top)
  const extent = Math.max(from.bottom + padding, to.bottom) - top
  const span = width + 2 * padding
  canvas.width = Math.ceil(span * scale)
  canvas.height = Math.ceil(extent * scale)
  canvas.className = 'sidebar-stream'
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, { left: to.left - bounds.left - padding + 'px', top: top - bounds.top + 'px',
    width: span + 'px', height: extent + 'px' })
  sidebar.append(canvas)
  ctx.setTransform(scale, 0, 0, scale, padding * scale, 0)
  const ink = getComputedStyle(canvas).color
  const rowY = to.top - top
  // Dots still waiting in Agent retain their exact color as well as their position.
  const travel = ctx.createLinearGradient(0, from.bottom - top, 0, rowY)
  travel.addColorStop(0, field?.color || ink)
  travel.addColorStop(.55, ink)

  // Follow each cell from the live field. Stagger neighboring columns and
  // give the dots independent arcs without funneling them through one point.
  const cols = Math.ceil(width / 3), rows = Math.ceil(height / 3)
  const bend = Math.min(.42, Math.abs(to.top - from.top) * .54 / width)
  const dots: {
    x: number; y: number; startX: number; startY: number; startR: number
    launchX: number; launchY: number; approachX: number; approachY: number
    delay: number; rate: number; arrival: number; dx: number; dy: number
  }[] = []
  for (let i = 0; i < cols * rows; i++) {
    const u = (i % cols + .5) / cols, v = (Math.floor(i / cols) + .5) / rows
    const x = u * width, y = v * height
    const origin = origins[i]
    const edgeX = Math.max(0, corner - Math.min(x, width - x))
    const edgeY = Math.max(0, corner - Math.min(y, height - y))
    if (!origin && edgeX * edgeX + edgeY * edgeY > corner * corner) continue
    // A fast second click can catch Agent before every cell has appeared.
    const startX = from.left - to.left + (origin?.x ?? u * from.width)
    const startY = from.top - top + (origin?.y ?? v * from.height)
    const delay = sweep * u + stagger * Math.random()
    const arrival = flight + sweep * u + stagger * Math.random()
    const distance = rowY + y - startY
    dots.push({
      x, y: rowY + y, startX, startY, startR: origin?.r ?? 0,
      delay, arrival, rate: 1 / (arrival - delay),
      launchX: startX + bend * (Math.random() * width - startX),
      launchY: startY + distance * (.2 + .35 * Math.random()),
      approachX: x + bend * (Math.random() * width - x),
      approachY: rowY + y - distance * .12 + height * (Math.random() - .5),
      dx: (Math.random() - .5) * 10, dy: (Math.random() - .5) * 10,
    })
  }

  const circle = (x: number, y: number, r: number) => {
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, 2 * Math.PI)
  }
  const outline = new Path2D()
  outline.roundRect(0, rowY, width, height, corner)
  let labelCovered = false, inFlight = true
  const draw = (t: number) => {
    // After the last flight only the destination row can change.
    if (inFlight) ctx.clearRect(-padding, 0, span, extent)
    else ctx.clearRect(-padding, rowY - 1, span, height + 2)
    inFlight = t < lastArrival
    // Keep the traveling dots free to cross the rows above the selection.
    if (inFlight) {
      ctx.fillStyle = travel
      ctx.beginPath()
      for (const dot of dots) {
        if (t >= dot.arrival) continue
        if (t <= dot.delay) {
          if (dot.startR) circle(dot.startX, dot.startY, dot.startR)
          continue
        }
        const p = ease((t - dot.delay) * dot.rate)
        const q = 1 - p
        const start = q * q * q, curve = 3 * p * q, end = p * p * p
        const x = start * dot.startX + curve * (q * dot.launchX + p * dot.approachX) + end * dot.x
        const y = start * dot.startY + curve * (q * dot.launchY + p * dot.approachY) + end * dot.y
        circle(x, y, (q * dot.startR + p * .9) * (1 - .8 * p * q))
      }
      ctx.fill()
    }
    if (t <= flight) return 0

    // Confine the arriving grains to the rounded tab. Each dot disperses
    // briefly and grows into its cell while later columns are still in flight.
    ctx.save()
    ctx.clip(outline)
    const front = (t - flight - stagger / 2) * width / sweep
    const tint = ctx.createLinearGradient(front - resolve * .6 * width / sweep, 0, front, 0)
    tint.addColorStop(0, selected)
    tint.addColorStop(1, ink)
    ctx.fillStyle = tint
    ctx.beginPath()
    for (const dot of dots) {
      if (t < dot.arrival) continue
      const phase = ease((t - dot.arrival) / resolve)
      const spread = 4 * phase * (1 - phase)
      const dx = dot.dx * spread, dy = dot.dy * spread
      if (spread > .05) {
        circle(dot.x - dx, dot.y - dy, .55 * spread)
        circle(dot.x - dy, dot.y + dx, .42 * spread)
      }
      circle(dot.x + dx, dot.y + dy, .9 + 2.3 * phase * (.4 + .6 * phase))
    }
    ctx.fill()
    ctx.restore()

    // Keep the original label intact. Only light mode needs to change ink
    // when the advancing fill covers the center of the text.
    const edge = front - resolve * .55 * width / sweep
    if (label && !labelCovered && edge >= labelCenter) {
      label.setAttribute('data-selection-ink', '')
      labelCovered = true
    }
    return Math.max(0, Math.min(width, edge))
  }
  function remove() {
    canvas.remove()
    label?.removeAttribute('data-selection-ink')
  }
  return { draw, iconCenter, remove }
}

function animateSelection(sidebar: HTMLElement, last: TabSelection, current: TabSelection) {
  const {layout, path} = current
  const nav = sidebar.querySelector<HTMLElement>(layout === 'compact' ? '.rail-modules' : '.nav-panel > nav')
  if (!nav) return
  const tabs = Array.from(nav.querySelectorAll<HTMLAnchorElement>('a[href]'))
  const source = tabs.find(tab => tab.hash === '#' + last.path)
  const target = tabs.find(tab => tab.matches('[aria-current="page"]'))
  if (!source || !target || source.closest('[inert]') || target.closest('[inert]') || nav.querySelector('.floating')) return

  const toAgent = path === 'agent', fromAgent = last.path === 'agent'
  const duration = seconds(sidebar, fromAgent ? '--agent-stream-ms' : '--nav-selection-ms') * 1000
  if (!duration) return
  const bounds = sidebar.getBoundingClientRect()
  const viewport = nav.getBoundingClientRect()
  const from = source.getBoundingClientRect(), to = target.getBoundingClientRect()
  if ([from, to].some(box => !box.height || box.bottom <= viewport.top || box.top >= viewport.bottom)) return

  const left = to.left - bounds.left, end = to.top - bounds.top
  const start = fromAgent ? end : last.position?.top ?? from.top - bounds.top
  const opacity = fromAgent ? 0 : last.position?.opacity ?? 1
  const {width, height} = to
  const keepHover = !fromAgent && !toAgent && target.matches(':hover') && window.matchMedia('(hover: hover)').matches
  const rows = toAgent || fromAgent ? [{row: toAgent ? source : target, top: start}] :
    Array.from(nav.querySelectorAll<HTMLElement>('a:not([href="#agent"]), .nav-disclosure'),
      row => ({ row, top: row.getBoundingClientRect().top - bounds.top }))
  const stream = fromAgent ? agentStream(sidebar, source, target, bounds, from, to) : undefined
  const highlight = stream ? undefined : document.createElement('span')
  if (highlight) {
    highlight.setAttribute('aria-hidden', 'true')
    highlight.className = 'sidebar-selection'
    Object.assign(highlight.style, { left: left + 'px', top: '0', width: width + 'px', height: height + 'px' })
    sidebar.append(highlight)
  }
  if (!toAgent) target.setAttribute('data-selection-target', fromAgent ? 'agent' : keepHover ? 'hover' : '')

  const events = new AbortController()
  let ink: HTMLElement | undefined
  let frame = 0, elapsed = 0, lastFrame = performance.now()
  // On a second selection the next glide starts at the last painted position.
  // Release the temporary canvas as soon as this transition ends.
  const position = { top: start, opacity }
  current.position = position
  const finish = () => {
    current.cancel = undefined
    events.abort()
    cancelAnimationFrame(frame)
    highlight?.remove()
    stream?.remove()
    target.removeAttribute('data-selection-target')
    ink?.removeAttribute('data-selection-ink')
  }
  function tick(now: number) {
    // Match the Agent field's time step so a slow first paint can't skip the flight.
    const delta = Math.max(0, now - lastFrame)
    elapsed += stream ? Math.min(32, delta) : delta
    lastFrame = Math.max(now, lastFrame)
    const t = elapsed / duration
    if (t >= 1) return settle()
    const y = toAgent ? start : start + (end - start) * ease(t)
    const edge = stream?.draw(t) ?? 0
    const alpha = toAgent ? opacity * (1 - ease(t)) : stream ? edge / width
      : opacity + (1 - opacity) * ease(t / .52)
    // Keep fractional positions on the transform when a rapid second click reverses the glide.
    if (highlight) {
      highlight.style.transform = 'translateY(' + y + 'px)'
      highlight.style.opacity = String(alpha)
    }
    // Keep the text on the moving fill legible, including across light themes.
    const covered = stream ? edge >= stream.iconCenter : alpha > .55
    const next = covered ? rows.find(item => Math.abs(item.top - y) < height / 2)?.row : undefined
    if (ink !== next) {
      ink?.removeAttribute('data-selection-ink')
      next?.setAttribute('data-selection-ink', '')
      ink = next
    }
    position.top = y
    position.opacity = alpha
    frame = requestAnimationFrame(tick)
  }
  function settle() {
    current.position = undefined
    finish()
  }
  const {signal} = events
  motionPreference.addEventListener('change', settle, {signal})
  if (stream) document.addEventListener('visibilitychange', settle, {signal})
  window.addEventListener('resize', settle, {signal})
  nav.addEventListener('scroll', settle, {signal})
  function onLayoutChange(event: Event) {
    if (event.target instanceof Element && event.target.closest('.sidebar-resizer, .nav-disclosure')) settle()
  }
  window.addEventListener('pointerdown', onLayoutChange, {signal})
  window.addEventListener('keydown', onLayoutChange, {signal})
  current.cancel = finish
  tick(lastFrame)
}

export function useSidebarSelection(side: RefObject<HTMLElement>, path: string, layout: Layout, userId: string) {
  const previous = useRef<TabSelection | null>(null)
  useLayoutEffect(() => {
    const last = previous.current
    const current: TabSelection = { path, layout, userId }
    previous.current = current
    const sidebar = side.current
    if (!sidebar || !last || last.layout !== layout || layout === 'mobile' || last.userId !== userId ||
        path === last.path || !canAnimate()) return

    animateSelection(sidebar, last, current)
    return () => current.cancel?.()
  }, [side, path, layout, userId])
}
