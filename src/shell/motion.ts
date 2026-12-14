import { useLayoutEffect, useRef, type RefObject } from 'react'
import { animate } from 'motion/mini'

const preference = window.matchMedia('(prefers-reduced-motion: no-preference)')
type Property = 'width' | 'height' | 'marginInlineStart' | 'marginInlineEnd' | 'opacity' | 'visibility' | 'transform' | 'transformOrigin' | 'gridTemplateRows' | 'backgroundColor'
type Surface = readonly [selector: string, ...properties: Property[]]
type Animation = ReturnType<typeof animate>
const active = new Set<Animation>()
type Timing = '--nav-duration-ms' | '--disclosure-duration-ms' | '--reorder-duration-ms' |
  '--switch-duration-ms' | '--switch-hover-ms' | '--overlay-enter-ms' | '--overlay-exit-ms' | '--view-fade-ms'

export function seconds(node: Element, token: Timing) {
  const ms = Number(getComputedStyle(node).getPropertyValue(token))
  return Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0
}

export function canAnimate() {
  return preference.matches && typeof Element.prototype.animate === 'function'
}

// Finish at the accessible resting state immediately if the preference changes mid-flight.
preference.addEventListener('change', () => {
  if (!preference.matches) for (const animation of active) animation.complete()
})

export function play(element: HTMLElement | SVGElement, property: Property, from: string, to: string,
  duration: number, ease: 'easeInOut' | 'easeOut', finish?: () => void, via: string[] = []) {
  // Callers set the resting state first. Never leave Motion's final pixel values
  // on the element where they would override responsive CSS or a later theme.
  const resting = element.style[property]
  let animation: Animation | undefined
  if (canAnimate() && duration > 0 && (from !== to || via.length)) {
    try {
      animation = animate(element, { [property]: [from, ...via, to] }, { duration, ease })
    } catch {
      // Older engines can expose animate() but reject individual properties.
    }
  }
  if (!animation) {
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) finish?.() })
    return () => { cancelled = true }
  }
  const track = animation
  active.add(track)
  void track.finished.then(() => {
    if (!active.delete(track)) return
    element.style[property] = resting
    finish?.()
  })
  return () => {
    if (active.delete(track)) track.cancel()
  }
}

// New content is already in its final layout. Fade it once without moving hit targets,
// changing scroll positions, or fading the first paint of a view.
export function useViewFade(root: RefObject<HTMLElement> | undefined, key: string, selector?: string) {
  const previous = useRef(key)
  useLayoutEffect(() => {
    if (previous.current === key) return
    previous.current = key
    if (!canAnimate()) return
    const node = selector ? root?.current?.querySelector<HTMLElement>(selector) : root?.current
    if (node) return play(node, 'opacity', '0.35', '1', seconds(node, '--view-fade-ms'), 'easeOut')
  }, [root, key, selector])
}

const notificationIcon: readonly Surface[] = [
  ['.bell-symbol', 'opacity', 'transform'], ['.bell-close', 'opacity', 'transform'],
]
// Opening the inbox can also collapse the sidebar. Measure both edges and any
// wrapping grid rows in the same layout pass so they use one set of endpoints.
export const desktopLayout: readonly Surface[] = [
  ['.sidebar', 'width'], ['.work-body', 'marginInlineStart', 'marginInlineEnd'],
  ['.desktop-brand', 'transform'],
  ['.nav-panel', 'opacity', 'visibility'], ['.rail-modules', 'opacity', 'visibility'],
  ...notificationIcon,
  ['.inbox-panel', 'opacity', 'transform', 'visibility'],
  [`#main-content :is(.sourcing-header, .buy-grid, .buy-detail-hero, .buy-quote,
    .buy-order-row, .buy-order-name > div, .mg-metrics, .directory-grid)`, 'gridTemplateRows'],
  // Interpolate the space that wrapping copy occupies so neighbouring icons
  // and actions stay in normal flow when a line breaks.
  [`#main-content :is(
    h1, h2, h3, p, .guide-panel li, .mg-metric > div, .mg-metric > small,
    .mg-review-callout > span, .mg-review-details dd, .mg-dl dd, .mg-cell-copy,
    .buy-card .buy-grade, .buy-order-name strong, .buy-order-name span,
    .buy-panel-head > small, .buy-quote-supplier, .buy-quote-action,
    .buy-event-details, .buy-timeline strong, .buy-tracking > div, .buy-facts dd, .location
  )`, 'height'],
]

// Wrapping flex rows need both endpoints. Keep controls in the same DOM (including
// focus and input state), and only take over positioning when the row count changes.
const wrapRows = `.primary-scroll :is(.view-strip, .buy-section-head, .buy-controls,
  .buy-order-filters, .buy-card-price)`

function measureRow(row: HTMLElement) {
  const bounds = row.getBoundingClientRect()
  const items = Array.from(row.children, child => {
    const rect = child.getBoundingClientRect()
    return { element: child as HTMLElement, x: rect.left - bounds.left - row.clientLeft, y: rect.top - bounds.top - row.clientTop,
      width: rect.width, height: rect.height }
  })
  return { row, width: bounds.width, height: bounds.height, items }
}

type Row = ReturnType<typeof measureRow>

// Round the turn between lines without fading or dragging the label through
// its neighbours. Use the same waypoint in reverse when the panel grows.
function rowPath(before: Row, after: Row, index: number) {
  const [wide, narrow] = before.width > after.width ? [before, after] : [after, before]
  const start = wide.items[index], end = narrow.items[index]
  if (end.y - start.y < start.height / 2 || start.x <= end.x) return []
  const middleWidth = (wide.width + narrow.width) / 2
  const middleHeight = (wide.height + narrow.height) / 2
  const x = Math.min(start.x, middleWidth - (start.width + end.width) / 2)
  // Use a small part of the lower row's gap to clear the first line before
  // crossing it. The control stays inside the panel while its row grows.
  const y = Math.min(end.y, middleHeight - Math.min(start.height, end.height) + 8)
  return [`translate(${x}px,${y}px)`]
}

function moveRow(before: Row, after: Row, duration: number, running: Set<() => void>) {
  const {row, items, height} = before
  if (Math.abs(height - after.height) < .5) return
  row.setAttribute('data-moving-row', '')
  const stop = items.map(({element, x, y, width}, index) => {
    const end = after.items[index]
    const from = `translate(${x}px,${y}px)`
    const to = `translate(${end.x}px,${end.y}px)`
    const original = { width: element.style.width, transform: element.style.transform }
    element.style.width = end.width + 'px'
    element.style.transform = to
    const size = width !== end.width && play(element, 'width', width + 'px', end.width + 'px', duration, 'easeInOut')
    const move = from !== to && play(element, 'transform', from, to, duration, 'easeInOut', undefined, rowPath(before, after, index))
    return () => {
      if (size) size()
      if (move) move()
      Object.assign(element.style, original)
    }
  })
  const release = () => {
    row.removeAttribute('data-moving-row')
    stop.forEach(fn => fn())
    running.delete(cancel)
  }
  const resize = play(row, 'height', height + 'px', after.height + 'px', duration, 'easeInOut', release)
  const cancel = () => { resize(); release() }
  running.add(cancel)
}

export const mobileLayout: readonly Surface[] = [
  ...notificationIcon,
  ['.sidebar', 'transform', 'opacity', 'visibility'], ['.side-scrim', 'opacity', 'visibility'],
  ['.mobile-toggle img', 'opacity', 'visibility'], ['.menu-icon', 'opacity', 'visibility'],
  ['.menu-close', 'opacity', 'visibility', 'transform'],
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

// CSS owns the endpoints, including breakpoint- and content-dependent dimensions.
// Sample before and after a toggle in batches. Motion only interpolates changed properties.
export function useMotionClasses(root: RefObject<HTMLElement>, classes: Record<string, boolean>,
  surfaces: readonly Surface[], durationVariable: Timing = '--nav-duration-ms') {
  const previous = useRef<readonly Surface[] | null>(null)
  const lastChange = useRef('')
  const running = useRef(new Set<() => void>())
  const fullTravel = useRef(0)
  useLayoutEffect(() => () => {
    running.current.forEach(cancel => cancel())
    running.current.clear()
  }, [surfaces])
  useLayoutEffect(() => {
    const node = root.current
    if (!node) return
    const changes = Object.keys(classes).filter(name => node.classList.contains(name) !== classes[name])
    // Never interpolate desktop measurements into the mobile layout or vice versa.
    const moving = previous.current === surfaces && canAnimate()
    previous.current = surfaces
    if (!changes.length) return
    const before = moving ? surfaces.flatMap(([selector, ...properties]) => {
      return Array.from(node.querySelectorAll<HTMLElement | SVGElement>(selector)).flatMap(element => {
        const style = getComputedStyle(element)
        return properties.map(property => ({ element, property, from: style[property] }))
      })
    }) : []
    const resizing = moving && surfaces === desktopLayout
    const rows = resizing ? Array.from(node.querySelectorAll<HTMLElement>(wrapRows), measureRow) : []
    const change = changes.join(' ')
    const reversing = running.current.size > 0 && change === lastChange.current
    lastChange.current = change
    running.current.forEach(cancel => cancel())
    running.current.clear()
    for (const name of changes) node.classList.toggle(name, classes[name])
    const frames = before.map(frame => ({ ...frame, to: getComputedStyle(frame.element)[frame.property] }))
      .filter(frame => frame.from !== frame.to)
    if (!frames.length) return
    const targets = rows.map(({row}) => measureRow(row))

    // Scale a reversal to the distance left, as with a native CSS transition.
    // Width, grid height, or backdrop opacity gives each group one shared progress value.
    const metric = frames.find(f => ['width', 'gridTemplateRows', 'opacity'].includes(f.property))
    let distance = metric ? Math.abs(parseFloat(metric.to) - parseFloat(metric.from)) : 0
    // Switch travel is a translation (toggle) or a horizontal scale (hover).
    const transform = !metric && frames.find(f => f.property === 'transform')
    if (transform && typeof DOMMatrixReadOnly === 'function') {
      const matrix = (value: string) => new DOMMatrixReadOnly(value === 'none' ? undefined : value)
      const a = matrix(transform.from), b = matrix(transform.to)
      distance = Math.hypot(a.m41 - b.m41, a.m11 - b.m11)
    }
    if (!reversing) fullTravel.current = distance
    const fraction = fullTravel.current > 0 ? Math.min(1, distance / fullTravel.current) : 1
    const duration = seconds(node, durationVariable) * fraction
    if (duration <= 0) return
    rows.forEach((row, i) => moveRow(row, targets[i], duration, running.current))
    for (const {element, property, from, to} of frames) {
      const cancel = play(element, property, from, to, duration, 'easeInOut', () => running.current.delete(cancel))
      running.current.add(cancel)
    }
  }, [root, classes, surfaces, durationVariable])
}
