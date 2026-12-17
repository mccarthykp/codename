import { forwardRef, useId, useLayoutEffect, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import { canAnimate, motionPreference, seconds } from './motion'
import { createField, type Draw } from './agentParticles'
import { agentShape } from './agentShape'

const canHover = window.matchMedia('(any-hover: hover)')
const mobile = window.matchMedia('(max-width: 760px)')
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

// Only the visible sidebar control hands off its last frame. The pane
// button and the mobile drawer continue to manage their own fields.
const sidebarFields = new WeakMap<HTMLElement, ReturnType<typeof dotField>>()

export function takeAgentField(control: HTMLElement) {
  return sidebarFields.get(control)?.takeFrame()
}

function animateAgent(path: SVGPathElement, control: HTMLElement, workspace: Element, dots: ReturnType<typeof dotField>) {
  const rail = !!control.closest('.rail-modules')
  const panel = !!control.closest('.nav-panel')
  let visible = false, frame = 0, last = -1
  let blend = 0, morphMs = 0

  function tick(now: number) {
    const index = Math.floor(now * .03)
    if (index > last) {
      const step = morphMs ? (index - last) * 1000 / (30 * morphMs) : 1
      blend = Math.max(0, Math.min(1, blend + (dots.engaged ? step : -step)))
      path.setAttribute('d', agentShape(index, blend * blend * (3 - 2 * blend)))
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
    const active = control.matches('[aria-current="page"], [aria-expanded="true"]')
    dots.setState(inView, active)
    const animating = inView && canAnimate()
    // Show the selected shape immediately on reveal, even with reduced motion.
    if ((!animating || last < 0) && blend !== Number(active)) {
      blend = Number(active)
      path.setAttribute('d', agentShape(0, blend))
    }
    if (!animating) {
      last = -1
      return
    }
    if (last < 0) {
      morphMs = seconds(control, '--agent-morph-ms') * 1000
      last = Math.floor(performance.now() * .03)
    }
    frame = requestAnimationFrame(tick)
  }

  const viewport = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    sync()
  })
  viewport.observe(control)
  const layout = new MutationObserver(sync)
  layout.observe(workspace, {attributes:true, attributeFilter:['class']})
  layout.observe(control, {attributeFilter: ['aria-current', 'aria-expanded']})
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
  let painted: Parameters<Draw> | undefined
  let scale = 1, color = ''
  let frame = 0, last = 0, progress = 0, duration = 0, trailMs = 0
  let width = 0, height = 0, curve = 0, x = 0, y = 0, targetX = 0, targetY = 0
  let visible = false, inside = false, strength = 0, impulse = 0, padding = 0
  let trailX = 0, trailY = 0
  let pressed = false, active = false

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
    const desktop = !mobile.matches
    const push = inside && moving ? 1 : 0
    const release = desktop ? 125 : 95
    strength += (push - strength) * (moving ? 1 - Math.exp(-delta / (inside ? 45 : release)) : 1)
    if (Math.abs(push - strength) < .01) strength = push
    const decay = moving ? Math.exp(-delta / (desktop ? 145 : 110)) : 0
    impulse *= decay
    if (impulse < .01) impulse = 0
    const dx = (targetX - x) * follow, dy = (targetY - y) * follow
    // Let the trail settle independently of the clearing radius and pointer speed.
    if (desktop && impulse && trailMs > 0) {
      const settle = Math.exp(-delta / trailMs)
      trailX = trailX * settle - dx / 12
      trailY = trailY * settle - dy / 12
      // Keep the vector shorter than one so repulsion still falls off in every direction.
      const limit = Math.max(1, Math.hypot(trailX, trailY) / .8)
      trailX /= limit
      trailY /= limit
    } else {
      trailX = trailY = 0
    }
    x += dx
    y += dy
    last = now

    // Include the travel time of the dots at the farthest corner.
    const far = Math.hypot(Math.max(width - x, x), Math.max(height - y, y))
    const radius = spreadRadius(progress, far * 1.35 + 6)
    painted = [x, y, radius, desktop ? strength * .84 : strength, now / 1000, moving ? progress : 0, impulse, trailX, trailY]
    draw(...painted)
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
    curve = corner.endsWith('%') ? rounding : Math.min(rounding, parseFloat(corner))
    duration = seconds(control, '--agent-spread-ms') * 1000
    trailMs = seconds(control, '--agent-trail-ms') * 1000
    renderer ??= createRenderer(canvas)
    scale = Math.min(devicePixelRatio, 2)
    color = style.color
    draw = renderer.prepare(width, height, color, scale, curve, padding)
    requestDraw()
  }

  function enter(event: PointerEvent) {
    if (!canHover.matches || event.pointerType === 'touch') return
    inside = true
    trailX = trailY = 0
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

  // Touch can morph the icon during a press without leaving a hover field behind.
  function press(event: PointerEvent) {
    if (event.pointerType === 'touch') pressed = true
  }

  function release() {
    pressed = false
  }

  function leave() {
    release()
    if (!inside) return
    inside = false
    last = performance.now()
    requestDraw()
  }

  function reset() {
    cancelAnimationFrame(frame)
    frame = progress = strength = impulse = 0
    draw?.(0, 0, 0, 0, 0, 0, 0, 0, 0)
    draw = undefined
    painted = undefined
    inside = false
    resize.disconnect()
  }

  // Keep only the inputs sent to the renderer. Reconstruct positions on
  // selection without reading GPU pixels or tracking a second live grid.
  function takeFrame() {
    const snapshot = { width, height, scale, curve, color, padding, painted }
    reset()
    return snapshot
  }

  function setState(inView: boolean, selected: boolean) {
    if (visible === inView && active === selected) return
    visible = inView
    active = selected
    if (visible) sync()
    else {
      cancelAnimationFrame(frame)
      frame = strength = impulse = 0
      inside = pressed = false
      resize.disconnect()
    }
  }

  function sync() {
    if (!visible) return
    if (!canHover.matches) inside = false
    if (!inside && !active) {
      if (mobile.matches || !draw) return reset()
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
  const state = new MutationObserver(sync)
  state.observe(document.documentElement, {attributeFilter: ['data-theme']})
  systemDark.addEventListener('change', sync)
  control.addEventListener('pointerdown', press)
  control.addEventListener('pointerup', release)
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
    control.removeEventListener('pointerdown', press)
    control.removeEventListener('pointerup', release)
    control.removeEventListener('pointerenter', enter)
    control.removeEventListener('pointermove', move)
    control.removeEventListener('pointerleave', leave)
    control.removeEventListener('pointercancel', leave)
    canHover.removeEventListener('change', sync)
    motionPreference.removeEventListener('change', prepare)
  }
  return {setState, paintActive, takeFrame, dispose, get engaged() { return active || inside || pressed }}
}

export const AgentIcon: LucideIcon = forwardRef(function AgentIcon({size = 16}, ref) {
  const gradientId = useId()
  const path = useRef<SVGPathElement>(null)
  const field = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = field.current!
    const control = canvas.parentElement!
    // Switching profiles replaces the rail portal. Ignore its detached outgoing host.
    const workspace = control.closest('.workspace')
    if (!workspace) return
    const dots = dotField(canvas, control)
    if (control.matches('a')) sidebarFields.set(control, dots)
    const stop = animateAgent(path.current!, control, workspace, dots)
    return () => {
      sidebarFields.delete(control)
      stop()
      dots.dispose()
    }
  }, [])
  return <>
    <canvas ref={field} className="agent-field" width={1} height={1} aria-hidden="true"/>
    <svg ref={ref} className="agent-blob" width={size} height={size} aria-hidden="true"
      viewBox="0 0 160 160">
      <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="62" y1="30" x2="98" y2="130">
          <stop stopColor="var(--agent-dot-start)"/>
          <stop offset=".45" stopColor="var(--accent)"/>
          <stop offset="1" stopColor="var(--agent-dot-end)"/>
        </linearGradient>
      </defs>
      <path ref={path} d={agentShape(0, 0)} fill={`url(#${gradientId})`}/>
    </svg>
  </>
})
