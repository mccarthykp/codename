import { forwardRef, useLayoutEffect, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import { canAnimate, motionPreference, seconds } from './motion'
import { createField, type Draw } from './agentParticles'

const desktopHover = window.matchMedia('(min-width: 761px) and (hover: hover)')
const mobile = window.matchMedia('(max-width: 760px)')
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
const goldenAngle = Math.PI * (3 - Math.sqrt(5))

// The foreground follows its own six-second loop, independent of hover.
// Reuse the same small set of SVG paths across all visible Agent controls.
const frames: string[] = []
function blobFrame(index: number) {
  if (frames[index]) return frames[index]
  const phase = index * 2 * Math.PI / 180
  let points = ''
  for (let i = 0; i < 37; i++) {
    const angle = i * goldenAngle + phase
    const wave = Math.sin(3 * angle + phase) * .17 + Math.cos(2 * angle - phase) * .12
    const radius = 62 * Math.sqrt((i + .5) / 37) * (1 + wave)
    points += 'M' + Math.round(80 + radius * Math.cos(angle)) + ' ' + Math.round(80 + radius * Math.sin(angle)) + 'h0'
  }
  frames[index] = points
  return points
}

function animateBlob(path: SVGPathElement, control: HTMLElement, workspace: Element) {
  const rail = !!control.closest('.rail-modules')
  const panel = !!control.closest('.nav-panel')
  let visible = false, frame = 0, last = -1

  function tick(now: number) {
    const index = Math.floor(now * .03) % 180
    if (last !== index) {
      path.setAttribute('d', blobFrame(index))
      last = index
    }
    frame = requestAnimationFrame(tick)
  }

  function sync() {
    cancelAnimationFrame(frame)
    const compact = workspace.classList.contains('compact')
    const shown = mobile.matches ? workspace.classList.contains('nav-open')
      : rail ? compact : !panel || !compact
    if (visible && shown && !document.hidden && canAnimate()) frame = requestAnimationFrame(tick)
  }

  const viewport = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    sync()
  })
  viewport.observe(control)
  const layout = new MutationObserver(sync)
  layout.observe(workspace, {attributes:true, attributeFilter:['class']})
  motionPreference.addEventListener('change', sync)
  mobile.addEventListener('change', sync)
  document.addEventListener('visibilitychange', sync)
  return () => {
    cancelAnimationFrame(frame)
    viewport.disconnect()
    layout.disconnect()
    motionPreference.removeEventListener('change', sync)
    mobile.removeEventListener('change', sync)
    document.removeEventListener('visibilitychange', sync)
  }
}

// Share a single worker and release it when the dashboard unmounts.
let worker: Worker | undefined
let clients = 0
function createRenderer(canvas: HTMLCanvasElement): ReturnType<typeof createField> {
  // A touch-only selection needs just one paint, with no animation worker.
  if (!desktopHover.matches || !canvas.transferControlToOffscreen || typeof Worker === 'undefined') return createField(canvas)
  worker ??= new Worker(new URL('./agentParticles.worker.ts', import.meta.url), {type: 'module'})
  const surface = canvas.transferControlToOffscreen()
  const {port1, port2} = new MessageChannel()
  worker.postMessage({canvas: surface, port: port2}, [surface, port2])
  clients++
  return {
    prepare(...size) {
      port1.postMessage({size})
      return (...dots) => port1.postMessage({dots})
    },
    dispose() {
      port1.postMessage('dispose')
      port1.close()
      clients--
      if (clients === 0) {
        worker?.terminate()
        worker = undefined
      }
    },
  }
}

function dotField(canvas: HTMLCanvasElement, control: HTMLElement) {
  let renderer: ReturnType<typeof createField> | undefined
  let draw: Draw | undefined
  let frame = 0, last = 0, progress = 0, duration = 0
  let width = 0, height = 0, x = 0, y = 0, targetX = 0, targetY = 0
  let inside = false, strength = 0
  let selected = control.hasAttribute('aria-current')

  function requestDraw() {
    if (!frame) frame = requestAnimationFrame(tick)
  }

  function tick(now: number) {
    frame = 0
    if (!draw) return
    // A pointer event can arrive just after the timestamp of its first frame.
    const delta = Math.max(0, now - last)
    const moving = canAnimate() && duration > 0
    const step = moving ? delta / duration : 1
    const filled = inside || selected
    progress = Math.max(0, Math.min(1, progress + (filled ? step : -step)))
    const follow = moving ? 1 - Math.exp(-delta / 45) : 1
    // Let the displaced dots settle without contracting the selected field.
    const push = inside && moving ? 1 : 0
    strength += (push - strength) * follow
    if (Math.abs(push - strength) < .01) strength = push
    x += (targetX - x) * follow
    y += (targetY - y) * follow
    last = now

    // The farthest corner determines full coverage even at the very edge.
    const extent = Math.hypot(Math.max(width - x, x), Math.max(height - y, y)) + 8
    const radius = extent * progress * (2 - progress)
    draw(x, y, radius, strength)
    if (!filled && !progress) {
      draw = undefined
      resize.disconnect()
    } else if (progress !== Number(filled) || strength !== push || Math.abs(targetX - x) + Math.abs(targetY - y) > .1) {
      requestDraw()
    }
  }

  function prepare() {
    if (!inside && !selected) return
    const bounds = canvas.getBoundingClientRect()
    width = bounds.width
    height = bounds.height
    if (!width || !height) return
    duration = seconds(control, '--agent-spread-ms') * 1000
    renderer ??= createRenderer(canvas)
    draw = renderer.prepare(width, height, getComputedStyle(canvas).color, Math.min(devicePixelRatio, 2))
    requestDraw()
  }

  function enter(event: PointerEvent) {
    if (!desktopHover.matches || event.pointerType === 'touch') return
    inside = true
    targetX = x = event.offsetX
    targetY = y = event.offsetY
    prepare()
    last = performance.now()
    resize.observe(canvas)
  }

  function move(event: PointerEvent) {
    if (!inside || !canAnimate()) return
    targetX = event.offsetX
    targetY = event.offsetY
    if (!frame) last = performance.now()
    requestDraw()
  }

  function leave() {
    if (!inside) return
    inside = false
    last = performance.now()
    requestDraw()
  }

  function reset() {
    cancelAnimationFrame(frame)
    frame = progress = strength = 0
    draw?.(0, 0, 0, 0)
    draw = undefined
    inside = false
    resize.disconnect()
  }

  function sync() {
    if (!desktopHover.matches) inside = false
    selected = control.hasAttribute('aria-current')
    if (!inside && !selected) return reset()
    if (!inside) progress = 1
    resize.observe(canvas)
    prepare()
  }

  // Give visible desktop buttons a head start without blocking the first hover.
  const idle = desktopHover.matches && window.requestIdleCallback?.(() => {
    if (desktopHover.matches && canvas.checkVisibility?.({visibilityProperty: true})) renderer ??= createRenderer(canvas)
  })
  const resize = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width !== width || entry.contentRect.height !== height) prepare()
  })
  // Both the expanded tab and the rail expose the current route through aria-current.
  const state = new MutationObserver(sync)
  state.observe(control, {attributeFilter: ['aria-current']})
  state.observe(document.documentElement, {attributeFilter: ['data-theme']})
  if (selected) {
    progress = 1
    resize.observe(canvas)
  }
  systemDark.addEventListener('change', sync)
  control.addEventListener('pointerenter', enter)
  control.addEventListener('pointermove', move)
  control.addEventListener('pointerleave', leave)
  control.addEventListener('pointercancel', leave)
  desktopHover.addEventListener('change', sync)
  motionPreference.addEventListener('change', prepare)
  return () => {
    if (idle) cancelIdleCallback(idle)
    state.disconnect()
    systemDark.removeEventListener('change', sync)
    reset()
    renderer?.dispose()
    control.removeEventListener('pointerenter', enter)
    control.removeEventListener('pointermove', move)
    control.removeEventListener('pointerleave', leave)
    control.removeEventListener('pointercancel', leave)
    desktopHover.removeEventListener('change', sync)
    motionPreference.removeEventListener('change', prepare)
  }
}

export const AgentIcon: LucideIcon = forwardRef(function AgentIcon({size = 16}, ref) {
  const path = useRef<SVGPathElement>(null)
  const field = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = field.current!
    const control = canvas.parentElement!
    // Switching profiles replaces the rail portal. Ignore its detached outgoing host.
    const workspace = control.closest('.workspace')
    if (!workspace) return
    const stopBlob = animateBlob(path.current!, control, workspace)
    const stopField = dotField(canvas, control)
    return () => { stopBlob(); stopField() }
  }, [])
  return <>
    <canvas ref={field} className="agent-field" width={1} height={1} aria-hidden="true"/>
    <svg ref={ref} className="agent-blob" width={size} height={size} aria-hidden="true"
      viewBox="0 0 160 160" fill="none" strokeLinecap="round" strokeWidth="16">
      <path ref={path} d={blobFrame(0)}/>
    </svg>
  </>
})
