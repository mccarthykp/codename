import { useLayoutEffect, useRef, type RefObject } from 'react'
import { animate } from 'motion/mini'

const preference = window.matchMedia('(prefers-reduced-motion: no-preference)')
type Property = 'width' | 'marginInlineStart' | 'opacity' | 'visibility' | 'transform' | 'transformOrigin' | 'gridTemplateRows' | 'backgroundColor'
type Surface = readonly [selector: string, ...properties: Property[]]
type Animation = ReturnType<typeof animate>
const active = new Set<Animation>()

export function canAnimate() {
  return preference.matches && typeof Element.prototype.animate === 'function'
}

// Finish at the accessible resting state immediately if the preference changes mid-flight.
preference.addEventListener('change', () => {
  if (!preference.matches) for (const animation of active) animation.complete()
})

export function play(element: HTMLElement | SVGElement, property: Property, from: string, to: string,
  duration: number, ease: 'easeInOut' | 'easeOut', finish?: () => void) {
  const animation = animate(element, { [property]: [from, to] }, { duration, ease })
  active.add(animation)
  void animation.finished.then(() => {
    if (active.delete(animation)) finish?.()
  })
  return () => {
    active.delete(animation)
    animation.cancel()
  }
}

export const desktopNavigation: readonly Surface[] = [
  ['.sidebar', 'width'], ['.work-body', 'marginInlineStart'], ['.nav-panel', 'opacity', 'visibility'],
  ['.rail-modules', 'opacity', 'visibility'],
]
export const mobileNavigation: readonly Surface[] = [
  ['.sidebar', 'transform', 'opacity', 'visibility'], ['.side-scrim', 'opacity', 'visibility'],
  ['.menu-icon i:first-child', 'transform'], ['.menu-icon i:nth-child(2)', 'opacity'],
  ['.menu-icon i:last-child', 'transform'],
]
export const moduleNavigation: readonly Surface[] = [
  ['.nav-section-body', 'gridTemplateRows'], ['.nav-disclosure svg', 'transform'],
]
export const settingSwitchMotion: readonly Surface[] = [
  ['.setting-switch', 'backgroundColor'], ['.setting-switch-thumb', 'transform'],
  ['.setting-switch-dot', 'transformOrigin'],
]
export const settingSwitchHoverMotion: readonly Surface[] = [['.setting-switch-dot', 'transform']]
export const noSurfaces: readonly Surface[] = []

// CSS owns the endpoints, including breakpoint- and content-dependent dimensions.
// Sample before and after a toggle in batches. Motion only interpolates changed properties.
export function useMotionClass(root: RefObject<HTMLElement>, name: string, enabled: boolean,
  surfaces: readonly Surface[], durationVariable = '--nav-duration-ms') {
  const initialized = useRef(false)
  const running = useRef(new Set<() => void>())
  const fullTravel = useRef(0)
  useLayoutEffect(() => () => {
    running.current.forEach(cancel => cancel())
    running.current.clear()
  }, [surfaces])
  useLayoutEffect(() => {
    const node = root.current
    if (!node) return
    const changed = node.classList.contains(name) !== enabled
    const moving = changed && initialized.current && canAnimate()
    initialized.current = true
    const before = moving ? surfaces.flatMap(([selector, ...properties]) => {
      const element = node.querySelector<HTMLElement | SVGElement>(selector)!
      const style = getComputedStyle(element)
      return properties.map(property => ({ element, property, from: style[property] }))
    }) : []
    const reversing = running.current.size > 0
    running.current.forEach(cancel => cancel())
    running.current.clear()
    node.classList.toggle(name, enabled)
    const frames = before.map(frame => ({ ...frame, to: getComputedStyle(frame.element)[frame.property] }))
    if (!frames.length) return

    // Scale a reversal to the distance left, as with a native CSS transition.
    // Width, grid height, or backdrop opacity gives each group one shared progress value.
    const metric = frames.find(f => ['width', 'gridTemplateRows', 'opacity'].includes(f.property))
    const distance = metric ? Math.abs(parseFloat(metric.to) - parseFloat(metric.from)) : 0
    if (!reversing) fullTravel.current = distance
    const fraction = fullTravel.current > 0 ? Math.min(1, distance / fullTravel.current) : 1
    const duration = parseFloat(getComputedStyle(node).getPropertyValue(durationVariable)) / 1000 * fraction
    for (const {element, property, from, to} of frames) {
      if (from === to || duration <= 0) continue
      const cancel = play(element, property, from, to, duration, 'easeInOut', () => {
        element.style[property] = ''
        running.current.delete(cancel)
      })
      running.current.add(cancel)
    }
  }, [root, name, enabled, surfaces, durationVariable])
}
