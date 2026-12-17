import { forwardRef, useLayoutEffect, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import { canAnimate, motionPreference, seconds } from './motion'
import { createField, type Draw } from './agentParticles'

const canHover = window.matchMedia('(any-hover: hover)')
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

function animateAgent(path: SVGPathElement, control: HTMLElement, workspace: Element, dots: ReturnType<typeof dotField>) {
  const rail = !!control.closest('.rail-modules')
  const panel = !!control.closest('.nav-panel')
  let visible = false, frame = 0, last = -1

  function tick(now: number) {
    const index = Math.floor(now * .03) % 180
    if (last !== index) {
      path.setAttribute('d', blobFrame(index))
      dots.paintActive(now)
      last = index
    }
    frame = requestAnimationFrame(tick)
  }

  function sync() {
    cancelAnimationFrame(frame)
    const compact = workspace.classList.contains('compact')
    const shown = mobile.matches ? panel && workspace.classList.contains('nav-open')
      : rail ? compact : !panel || !compact
    const inView = visible && shown && !document.hidden
    dots.setVisible(inView)
    if (inView && canAnimate()) frame = requestAnimationFrame(tick)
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
  if (!canvas.transferControlToOffscreen || typeof Worker === 'undefined') return createField(canvas)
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

// Start with a small circular burst, independent of the width of the tab.
function spreadRadius(progress: number, extent: number) {
  const burst = 24 * (1 - (1 - progress) ** 3)
  const sweep = Math.max(0, (progress - .25) / .75)
  return burst + (extent - 24) * sweep * sweep * (3 - 2 * sweep)
}

function dotField(canvas: HTMLCanvasElement, control: HTMLElement) {
  let renderer: ReturnType<typeof createField> | undefined
  let draw: Draw | undefined
  let frame = 0, last = 0, progress = 0, duration = 0
  let width = 0, height = 0, x = 0, y = 0, targetX = 0, targetY = 0
  let visible = false, inside = false, strength = 0, impulse = 0, padding = 0
  const isActive = () => control.matches('[aria-current="page"], [aria-expanded="true"]')
  let active = isActive()

  function requestDraw() {
    if (visible && !frame) frame = requestAnimationFrame(tick)
  }

  function tick(now: number) {
    frame = 0
    if (!draw) return
    // A pointer event can arrive just after the timestamp of its first frame.
    const delta = Math.max(0, now - last)
    const moving = canAnimate() && duration > 0
    const step = moving ? Math.min(32, delta) / duration : 1
    const filled = inside || active
    progress = Math.max(0, Math.min(1, progress + (filled ? step : -step)))
    const follow = moving ? 1 - Math.exp(-delta / 22) : 1
    // Clear a pocket under the pointer. Only actual travel can push dots past the edge.
    const push = inside && moving ? 1 : 0
    strength += (push - strength) * (moving ? 1 - Math.exp(-delta / (inside ? 45 : 95)) : 1)
    if (Math.abs(push - strength) < .01) strength = push
    impulse = moving ? impulse * Math.exp(-delta / 110) : 0
    if (impulse < .01) impulse = 0
    x += (targetX - x) * follow
    y += (targetY - y) * follow
    last = now

    // Include the travel time of the dots at the farthest corner.
    const far = Math.hypot(Math.max(width - x, x), Math.max(height - y, y))
    const radius = spreadRadius(progress, far * 1.35 + 6)
    draw(x, y, radius, strength, now / 1000, moving ? progress : 0, impulse)
    if (!filled && !progress) {
      draw = undefined
      resize.disconnect()
    } else if (progress !== Number(filled) || strength !== push || impulse > 0 ||
      Math.abs(targetX - x) + Math.abs(targetY - y) > .1) {
      requestDraw()
    }
  }

  function prepare() {
    if (!visible || (!inside && !active)) return
    const style = getComputedStyle(canvas)
    padding = -parseFloat(style.left)
    width = parseFloat(style.width) - 2 * padding
    height = parseFloat(style.height) - 2 * padding
    if (!(width > 0 && height > 0)) return
    const corner = getComputedStyle(control).borderTopLeftRadius
    const rounding = Math.min(width, height) / 2
    const curve = corner.endsWith('%') ? rounding : Math.min(rounding, parseFloat(corner))
    duration = seconds(control, '--agent-spread-ms') * 1000
    renderer ??= createRenderer(canvas)
    draw = renderer.prepare(width, height, style.color, Math.min(devicePixelRatio, 2), curve, padding)
    requestDraw()
  }

  function enter(event: PointerEvent) {
    if (!canHover.matches || event.pointerType === 'touch') return
    inside = true
    targetX = x = event.offsetX
    targetY = y = event.offsetY
    prepare()
    last = performance.now()
    resize.observe(canvas)
  }

  function move(event: PointerEvent) {
    if (!inside || event.pointerType === 'touch' || !canAnimate()) return
    const travel = Math.hypot(event.offsetX - targetX, event.offsetY - targetY)
    impulse = Math.min(1, impulse + travel / 12)
    targetX = event.offsetX
    targetY = event.offsetY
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
    frame = progress = strength = impulse = 0
    draw?.(0, 0, 0, 0, 0, 0, 0)
    draw = undefined
    inside = false
    resize.disconnect()
  }

  function setVisible(value: boolean) {
    if (visible === value) return
    visible = value
    if (visible) sync()
    else {
      cancelAnimationFrame(frame)
      frame = strength = impulse = 0
      inside = false
      resize.disconnect()
    }
  }

  function sync() {
    if (!visible) return
    if (!canHover.matches) inside = false
    const wasActive = active
    active = isActive()
    if (!inside && !active) {
      if (!wasActive || mobile.matches || !draw) return reset()
      last = performance.now()
      requestDraw()
      return
    }
    if (!inside) progress = 1
    resize.observe(canvas)
    prepare()
  }

  // Give visible desktop buttons a head start without blocking the first hover.
  const idle = !mobile.matches && canHover.matches && window.requestIdleCallback?.(() => {
    if (canHover.matches && canvas.checkVisibility?.({visibilityProperty: true})) renderer ??= createRenderer(canvas)
  })
  const resize = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width !== width + 2 * padding || entry.contentRect.height !== height + 2 * padding) prepare()
  })
  // The tab reflects the current route, and the corner button reflects its pane.
  const state = new MutationObserver(sync)
  state.observe(control, {attributeFilter: ['aria-current', 'aria-expanded']})
  state.observe(document.documentElement, {attributeFilter: ['data-theme']})
  systemDark.addEventListener('change', sync)
  control.addEventListener('pointerenter', enter)
  control.addEventListener('pointermove', move)
  control.addEventListener('pointerleave', leave)
  control.addEventListener('pointercancel', leave)
  canHover.addEventListener('change', sync)
  motionPreference.addEventListener('change', prepare)
  // Reuse the blob's visibility-aware 30 fps loop for both hover and selection.
  function paintActive(now: number) {
    if ((active || inside) && !frame && now !== last && duration > 0) tick(now)
  }

  function dispose() {
    if (idle) cancelIdleCallback(idle)
    state.disconnect()
    systemDark.removeEventListener('change', sync)
    reset()
    renderer?.dispose()
    control.removeEventListener('pointerenter', enter)
    control.removeEventListener('pointermove', move)
    control.removeEventListener('pointerleave', leave)
    control.removeEventListener('pointercancel', leave)
    canHover.removeEventListener('change', sync)
    motionPreference.removeEventListener('change', prepare)
  }
  return {setVisible, paintActive, dispose}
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
    const dots = dotField(canvas, control)
    const stop = animateAgent(path.current!, control, workspace, dots)
    return () => { stop(); dots.dispose() }
  }, [])
  return <>
    <canvas ref={field} className="agent-field" width={1} height={1} aria-hidden="true"/>
    <svg ref={ref} className="agent-blob" width={size} height={size} aria-hidden="true"
      viewBox="0 0 160 160" fill="none" strokeLinecap="round" strokeWidth="16">
      <path ref={path} d={blobFrame(0)}/>
    </svg>
  </>
})
