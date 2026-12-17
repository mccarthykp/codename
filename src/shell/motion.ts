import { useLayoutEffect, useRef, type RefObject } from 'react'
import { animate } from 'motion/mini'

export const motionPreference = window.matchMedia('(prefers-reduced-motion: no-preference)')
type Property = 'width' | 'height' | 'marginInlineStart' | 'marginInlineEnd' | 'opacity' | 'visibility' | 'transform' | 'left' | 'right' | 'gridTemplateRows' | 'backgroundColor'
type Surface = readonly [selector: string, ...properties: Property[]]
type Animation = ReturnType<typeof animate>
const active = new Set<Animation>()
const rowTurn = .16
type Timing = '--nav-selection-ms' | '--agent-stream-ms' | '--agent-spread-ms' | '--agent-trail-ms' | '--nav-duration-ms' | '--disclosure-duration-ms' | '--reorder-duration-ms' |
  '--switch-duration-ms' | '--switch-hover-ms' | '--overlay-enter-ms' | '--overlay-exit-ms'

export function seconds(node: Element, token: Timing) {
  const ms = Number(getComputedStyle(node).getPropertyValue(token))
  return Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0
}

export function canAnimate() {
  return motionPreference.matches && typeof Element.prototype.animate === 'function'
}

// Finish at the accessible resting state immediately if the preference changes mid-flight.
motionPreference.addEventListener('change', () => {
  if (!motionPreference.matches) for (const animation of active) animation.complete()
})

export function play(element: HTMLElement | SVGElement, property: Property, from: string, to: string,
  duration: number, ease: 'easeInOut' | 'easeOut', finish?: () => void, via: string[] = [], viaAt = .5) {
  // Callers set the resting state first. Never leave Motion's final pixel values
  // on the element where they would override responsive CSS or a later theme.
  const resting = element.style[property]
  let animation: Animation | undefined
  if (canAnimate() && duration > 0 && (from !== to || via.length)) {
    try {
      animation = animate(element, { [property]: [from, ...via, to] }, {
        duration, ease, times: via.length === 2 ? [0, rowTurn, 1 - rowTurn, 1] : via.length === 1 ? [0, viaAt, 1] : undefined,
      })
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

const notificationIcon: readonly Surface[] = [
  ['.bell-symbol', 'opacity', 'transform'], ['.bell-close', 'opacity', 'transform'],
]
const desktopPanes: readonly Surface[] = [
  ...notificationIcon,
  ['.side-pane', 'opacity', 'transform', 'visibility', 'width', 'height'],
]
// Opening the inbox can also collapse the sidebar. Measure both edges and any
// wrapping grid rows in the same layout pass so they use one set of endpoints.
export const desktopLayout: readonly Surface[] = [
  ['.sidebar', 'width'], ['.sidebar-resizer', 'left'], ['.work-body', 'marginInlineStart', 'marginInlineEnd'],
  ['.desktop-brand', 'opacity', 'visibility'],
  ['.nav-panel', 'opacity', 'visibility'], ['.rail-modules', 'opacity', 'visibility'],
  ...desktopPanes,
  [`#main-content :is(.sourcing-header, .buy-grid, .buy-detail-hero, .buy-quote,
    .buy-order-row, .buy-order-name > div, .directory-grid)`, 'gridTemplateRows'],
  // Interpolate the space that wrapping copy occupies so neighbouring icons
  // and actions stay in normal flow when a line breaks.
  [`#main-content :is(
    h1, h2, h3, p, .guide-panel li, .mg-split > .mg-panel, .mg-lenders > article,
    .mg-metric, .mg-metric > div, .mg-metric > small,
    .mg-review-callout > span, .mg-review-details dd, .mg-dl dd, .mg-cell-copy,
    .buy-grid > article, .directory-card, .buy-card .buy-grade, .buy-order-name strong, .buy-order-name span,
    .buy-panel-head > small, .buy-quote-supplier, .buy-quote-action,
    .buy-event-details, .buy-timeline strong, .buy-tracking > div, .buy-facts dd, .location
  )`, 'height'],
]

// Wrapping controls and card grids need both endpoints. Keep controls in the same DOM (including
// focus and input state), and only take over positioning when the row count changes.
const cardGrids = '.mg-metrics, .mg-split, .mg-lenders, .mg-review-grid, .buy-detail-columns'
const collections = '.buy-grid, .directory-grid, .buy-controls, .buy-order-filters'
const wrapRows = `.primary-scroll :is(.view-strip, .buy-section-head, .buy-panel-head,
  .buy-card-price, ${cardGrids}, ${collections})`

function measureRow(row: HTMLElement) {
  const bounds = row.getBoundingClientRect()
  const left = bounds.left + row.clientLeft, top = bounds.top + row.clientTop
  const items = Array.from(row.children, child => {
    const rect = child.getBoundingClientRect()
    return { element: child as HTMLElement, x: rect.left - left, y: rect.top - top,
      width: rect.width, height: rect.height }
  })
  return { row, width: bounds.width, height: bounds.height, items, interrupted: row.hasAttribute('data-moving-row') }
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

// Move the lower row down before it slides across. Keep the metric cards
// wide enough for their headings and preserve the chart-to-capital split.
function cardTurn(before: Row, after: Row) {
  const [wide, narrow] = before.width > after.width ? [before, after] : [after, before]
  if (!wide.items.every(item => item.y < .5) || !narrow.items.some(item => item.y > .5)) return
  const [first, second] = wide.items
  const gap = (second.x - first.width) / 2
  const travel = gap * (wide.items.length - 1)
  const distance = wide.width - narrow.width
  const split = wide.items.length === 2
  const turn = split ? .2 : Math.min(.2, travel / distance)
  const scale = split ? 1 - turn * distance / wide.width : 1
  const extra = Math.max(0, first.height - narrow.items[0].height)
  const last = wide.items.length - 1
  return {
    at: before === wide ? turn : 1 - turn,
    width: (index: number) => wide.items[index].width * scale,
    height: narrow.height + extra + Math.max(0, wide.items[last].height - narrow.items[last].height),
    position(index: number) {
      const x = split ? wide.items[index].x * scale : (first.width + gap) * index
      const y = narrow.items[index].y
      return `translate(${x}px,${y ? y + extra : 0}px)`
    },
  }
}

// A catalog can change from three columns to two, so a card may need to cross
// another moving in the opposite direction. Separate rows before sliding across,
// then close the temporary gaps. Use the same path in reverse when space returns.
function collectionTurn(before: Row, after: Row) {
  const breaks = ({items}: Row) => items.map((item, i) => i > 0 && item.x < items[i-1].x + items[i-1].width - .5)
  const start = breaks(before), end = breaks(after)
  if (start.every((wrap, i) => wrap === end[i])) return
  const [wide, narrow] = before.width > after.width ? [before, after] : [after, before]
  const gap = narrow.items[1].x > narrow.items[0].x
    ? narrow.items[1].x - narrow.items[0].x - narrow.items[0].width
    : narrow.items[1].y - narrow.items[0].y - narrow.items[0].height
  const inset = narrow.height - Math.max(...narrow.items.map(item => item.y + item.height))
  let bottom = 0, top = 0
  const offsets = narrow.items.map((item, i) => {
    if (start[i] || end[i]) top = bottom + gap
    const height = Math.max(item.height, wide.items[i].height)
    bottom = Math.max(bottom, top + height)
    return top
  })
  // Keep filter fields at their intrinsic widths while cards follow the pane edge.
  const scale = wide.row.matches('.buy-controls, .buy-order-filters') ? 1
    : 1 - rowTurn * (wide.width - narrow.width) / wide.width
  const stages = [before, after]
  return {
    height: bottom + inset,
    position: (i: number) => stages.map(row => {
      const x = row.items[i].x * (row === wide ? scale : 1)
      return `translate(${x}px,${offsets[i]}px)`
    }),
    width: (i: number) => stages.map(row => row.items[i].width * (row === wide ? scale : 1) + 'px'),
  }
}

function moveRow(before: Row, after: Row, duration: number, running: Set<() => void>) {
  const {row, items, height} = before
  const collection = row.matches(collections)
  const grid = collection || row.matches(cardGrids)
  const turn = !collection && grid ? cardTurn(before, after) : undefined
  const rows = collection ? collectionTurn(before, after) : undefined
  const reflow = grid ? turn || rows : Math.abs(height - after.height) >= .5
  if (!before.interrupted && !reflow) return
  row.setAttribute('data-moving-row', '')
  const stop = items.map(({element, x, y, width}, index) => {
    const end = after.items[index]
    const from = `translate(${x}px,${y}px)`
    const to = `translate(${end.x}px,${end.y}px)`
    const original = { width: element.style.width, transform: element.style.transform }
    element.style.width = end.width + 'px'
    element.style.transform = to
    const via = rows ? rows.position(index) : turn ? [turn.position(index)] : grid ? [] : rowPath(before, after, index)
    const sizes = rows ? rows.width(index) : turn ? [turn.width(index) + 'px'] : []
    const size = (sizes.length || width !== end.width) && play(element, 'width', width + 'px', end.width + 'px',
      duration, 'easeInOut', undefined, sizes, turn?.at)
    const move = (via.length || from !== to) && play(element, 'transform', from, to, duration, 'easeInOut', undefined, via, turn?.at)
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
  const resize = play(row, 'height', height + 'px', after.height + 'px', duration, 'easeInOut', release,
    rows ? [rows.height + 'px', rows.height + 'px'] : turn ? [turn.height + 'px']
      : height === after.height ? [height + 'px'] : [], turn?.at)
  const cancel = () => { resize(); release() }
  running.add(cancel)
}

export const mobileLayout: readonly Surface[] = [
  ...notificationIcon,
  ['.sidebar', 'transform', 'opacity', 'visibility'], ['.side-scrim', 'opacity', 'visibility'],
  ['.mobile-toggle .company-logo, .mobile-toggle .workspace-name, .menu-icon', 'opacity', 'visibility'],
  ['.menu-close', 'opacity', 'visibility', 'transform'],
  ['.menu-icon i:first-child', 'transform'], ['.menu-icon i:nth-child(2)', 'opacity'],
  ['.menu-icon i:last-child', 'transform'],
]
export const moduleNavigation: readonly Surface[] = [
  ['.nav-section-body', 'gridTemplateRows'], ['.nav-disclosure svg', 'transform'],
]
export const settingSwitchMotion: readonly Surface[] = [
  ['.setting-switch', 'backgroundColor'], ['.setting-switch-dot', 'left', 'right'],
]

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
    // Splitting an already open pane leaves the sidebar and main column alone.
    // On interruption, always include any surfaces still traveling.
    const paneOnly = surfaces === desktopLayout && !running.current.size &&
      changes.every(name => name === 'agent-open' || name === 'inbox-open')
    const tracks = paneOnly ? desktopPanes : surfaces
    const before = moving ? tracks.flatMap(([selector, ...properties]) => {
      return Array.from(node.querySelectorAll<HTMLElement | SVGElement>(selector)).flatMap(element => {
        const style = getComputedStyle(element)
        // The computed style is live. Snapshot the values before the class change.
        return properties.map(property => ({ element, style, property, from: style[property] }))
      })
    }) : []
    const resizing = moving && tracks === desktopLayout
    const rows = resizing ? Array.from(node.querySelectorAll<HTMLElement>(wrapRows), measureRow) : []
    const change = changes.join(' ')
    const reversing = running.current.size > 0 && change === lastChange.current
    lastChange.current = change
    running.current.forEach(cancel => cancel())
    running.current.clear()
    for (const name of changes) node.classList.toggle(name, classes[name])
    const frames = before.map(frame => ({ ...frame, to: frame.style[frame.property] }))
      .filter(frame => frame.from !== frame.to)
    if (!frames.length) return
    const targets = rows.map(({row}) => measureRow(row))

    // Scale a reversal to the distance left, as with a native CSS transition.
    // Either switch edge can be stationary during hover. Use the moving edge.
    const metric = frames.find(f => ['width', 'gridTemplateRows', 'opacity', 'left', 'right'].includes(f.property))
    const distance = metric ? Math.abs(parseFloat(metric.to) - parseFloat(metric.from)) : 0
    if (!reversing) fullTravel.current = distance
    const fraction = fullTravel.current > 0 ? Math.min(1, distance / fullTravel.current) : 1
    const hoverOnly = surfaces === settingSwitchMotion && change === 'is-hovered'
    const duration = seconds(node, hoverOnly ? '--switch-hover-ms' : durationVariable) * fraction
    if (duration <= 0) return
    rows.forEach((row, i) => moveRow(row, targets[i], duration, running.current))
    for (const {element, property, from, to} of frames) {
      // The pointer can keep moving during a snap. Let the three shared edges
      // follow the live CSS destination instead of landing on a stale pixel value.
      const trackRail = resizing && changes.includes('compact') &&
        (property === 'marginInlineStart' || element.matches('.sidebar, .sidebar-resizer'))
      const cancel = play(element, property, from, trackRail ? 'var(--rail)' : to,
        duration, 'easeInOut', () => running.current.delete(cancel))
      running.current.add(cancel)
    }
  }, [root, classes, surfaces, durationVariable])
}
