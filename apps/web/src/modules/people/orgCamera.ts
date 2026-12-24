import { canAnimate, motionPreference, seconds } from '../../shell/motion'

export type Point = {x: number; y: number}
type Camera = Point & {scale: number}

export function toWorld(point: Point, camera: Camera): Point {
  return {x: (point.x - camera.x) / camera.scale, y: (point.y - camera.y) / camera.scale}
}

// Only the world transform and the grid change during navigation. Keep the
// displayed view separate from the destination so gestures can take over
// mid-frame without re-rendering the directory, people or connecting paths.
export function createOrgCamera(surface: HTMLElement, world: HTMLElement, mobile: boolean) {
  let shown: Camera = {x:0, y:0, scale:1}
  let fitted = shown, target = shown, from = shown
  let mode: 'fit' | 'manual' | 'zoom' = 'fit'
  let ready = false
  let grid = 0, spacing = 0, frame = 0, started = 0, last = 0
  const duration = seconds(surface, '--nav-duration-ms') * 1000

  function draw(view: Camera) {
    const {x, y, scale} = view
    // Thin the grid in powers of two so the remaining dots stay on snap points.
    if (scale !== shown.scale || !spacing) {
      spacing = grid * scale * 2 ** Math.max(0, Math.ceil(Math.log2(.7 / scale)))
      surface.style.backgroundSize = spacing + 'px ' + spacing + 'px'
    }
    surface.style.backgroundPosition = (x - spacing / 2) + 'px ' + (y - spacing / 2) + 'px'
    world.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')'
    shown = view
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    target = shown
  }

  function tick(now: number) {
    last = now
    const t = Math.min(1, Math.max(0, (now - started) / duration))
    if (t === 1) {
      frame = 0
      draw(target)
      return
    }
    const remaining = (1 - t) ** 3
    draw({x:target.x + (from.x - target.x) * remaining,
      y:target.y + (from.y - target.y) * remaining,
      scale:target.scale + (from.scale - target.scale) * remaining})
    frame = requestAnimationFrame(tick)
  }

  function move(view: Camera, animate = true) {
    if (animate && ready && duration && canAnimate()) {
      if (view.x === target.x && view.y === target.y && view.scale === target.scale) return
      from = shown
      target = view
      // A stream of wheel or resize events must not keep restarting frame one.
      started = frame ? last : performance.now()
      if (!frame) {
        last = started
        frame = requestAnimationFrame(tick)
      }
    } else {
      stop()
      target = view
      draw(view)
    }
  }

  function zoom(anchor: Point, next: Point, factor: number, animate = true) {
    // Accumulate wheel steps only while continuing in the same direction.
    // On reversal the anchor and scale both come from the visible frame.
    const continuing = mode === 'zoom' && (target.scale - shown.scale) * (factor - 1) > 0
    const view = continuing ? target : shown
    const min = Math.min(view.scale, fitted.scale, mobile ? .1 : .25)
    const scale = Math.min(mobile ? 4 : 2.5, Math.max(min, view.scale * factor))
    if (scale === view.scale && anchor.x === next.x && anchor.y === next.y && (continuing || !frame)) return
    const point = toWorld(anchor, shown)
    mode = 'zoom'
    move({x:next.x - point.x * scale, y:next.y - point.y * scale, scale}, animate)
  }

  function finish() {
    if (frame) move(target, false)
  }
  motionPreference.addEventListener('change', finish)
  return {
    get position() { return shown },
    resize(view: Camera, step: number, shift: Point) {
      fitted = view
      if (grid !== step) {
        grid = step
        spacing = 0
        ready = false
      }
      if (mode === 'fit') move(fitted)
      else if (shift.x || shift.y || !ready) move({...target, x:target.x + shift.x, y:target.y + shift.y})
      ready = true
    },
    fit() {
      mode = 'fit'
      move(fitted)
    },
    focus(view: Camera) {
      mode = 'manual'
      move(view)
    },
    zoom,
    stop,
    hold() {
      mode = 'manual'
      stop()
    },
    hide() {
      stop()
      ready = false
      mode = 'fit'
    },
    dispose() {
      stop()
      motionPreference.removeEventListener('change', finish)
    },
  }
}
