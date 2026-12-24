import { useLayoutEffect, useRef, type RefObject } from 'react'

export const tooltipDelayMs = 350
export const motionPreference = window.matchMedia('(prefers-reduced-motion: no-preference)')
type Property = 'width' | 'height' | 'marginInlineStart' | 'marginInlineEnd' | 'opacity' | 'visibility' | 'transform' | 'left' | 'right' | 'gridTemplateRows' | 'backgroundColor'
type Surface = readonly [selector: string, ...properties: Property[]]
type Layout = readonly {on: string[]; surfaces: readonly Surface[]; reflow?: boolean}[]
export type Tracks = Partial<Record<Property, string[]>>
const active = new Set<Animation>()
const rowTurn = .16
type Timing = '--agent-stream-ms' | '--agent-spread-ms' | '--agent-trail-ms' | '--agent-thinking-ms' |
  '--nav-duration-ms' | '--disclosure-duration-ms' | '--reorder-duration-ms' |
  '--switch-duration-ms' | '--switch-hover-ms' | '--overlay-enter-ms' | '--overlay-exit-ms'

export function seconds(node: Element, token: Timing, style = getComputedStyle(node)) {
  const ms = Number(style.getPropertyValue(token))
  return Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0
}

export function canAnimate() {
  return motionPreference.matches && typeof Element.prototype.animate === 'function'
}

// Finish at the accessible resting state immediately if the preference changes mid-flight.
motionPreference.addEventListener('change', () => {
  if (!motionPreference.matches) for (const animation of active) animation.finish()
})

const noop = () => {}
function completeSoon(finish?: () => void) {
  if (!finish) return noop
  let cancelled = false
  queueMicrotask(() => { if (!cancelled) finish() })
  return () => { cancelled = true }
}

// One native animation per compatible group. CSS already owns the destination,
// so removing the effect also releases pixel measurements for responsive layouts.
export function play(element: HTMLElement | SVGElement, tracks: Tracks, duration: number,
  easing: 'in-out' | 'out', finish?: () => void, offset?: number[]) {
  if (duration <= 0 || !canAnimate()) return completeSoon(finish)
  let animation: Animation
  try {
    animation = element.animate(offset ? {...tracks, offset} : tracks, {duration: duration * 1000, easing: 'ease-' + easing, fill: 'both'})
  } catch {
    // Some engines expose animate() but reject individual properties.
    return completeSoon(finish)
  }
  active.add(animation)
  void animation.finished.then(() => {
    if (!active.delete(animation)) return
    animation.cancel()
    finish?.()
  }, () => active.delete(animation))
  return () => {
    if (active.delete(animation)) animation.cancel()
  }
}

const notificationIcon: readonly Surface[] = [
  ['.bell-symbol', 'opacity', 'transform'], ['.bell-close', 'opacity', 'transform'],
]
// Opening a pane can also collapse the sidebar. Measure only the affected groups,
// using one pair of layout passes even if both sides change together.
export const desktopLayout: Layout = [
  {on: ['compact'], surfaces: [
    ['.sidebar', 'width'], ['.sidebar-resizer', 'left'], ['.desktop-brand', 'opacity', 'visibility'],
    ['.nav-panel', 'opacity', 'visibility'], ['.rail-modules', 'opacity', 'visibility'],
  ]},
  {on: ['inbox-open'], surfaces: notificationIcon},
  {on: ['inbox-open', 'agent-open'], surfaces: [
    ['.side-pane', 'opacity', 'transform', 'visibility', 'width', 'height'],
  ]},
  {on: ['pane-open'], surfaces: [
    ['.messenger[data-detail=true] > aside', 'width', 'opacity', 'visibility'],
    ['.messenger[data-detail=true] .contact-list', 'width'],
  ]},
  {on: ['compact', 'pane-open'], reflow: true, surfaces: [
    ['.work-body', 'marginInlineStart', 'marginInlineEnd'],
    [`#main-content :is(.sourcing-header, .buy-grid, .buy-detail-hero, .buy-quote,
      .buy-order-row, .buy-order-name > div, .directory-grid)`, 'gridTemplateRows'],
    // Interpolate the space that wrapping copy occupies so neighbouring icons
    // and actions stay in normal flow when a line breaks.
    [`#main-content :is(
      h1, h2, h3, p, .guide-panel li, .mg-split > .mg-panel, .mg-lenders > article,
      .mg-metric, .mg-metric > div, .mg-metric > small,
      .mg-review-callout > span, .ui-approval-details dd, .mg-dl dd, .mg-cell-copy,
      .buy-grid > article, .directory-card, .buy-card .buy-grade, .buy-order-name strong, .buy-order-name span,
      .buy-panel-head > small, .buy-quote-supplier, .buy-quote-action,
      .ui-event-details, .ui-activity strong, .buy-tracking > div, .ui-record dd, .location
    )`, 'height'],
  ]},
]

// Wrapping controls and card grids need both endpoints. Keep controls in the same DOM (including
// focus and input state), and only take over positioning when the row count changes.
const cardGrids = '.mg-metrics, .mg-split, .mg-lenders, .ui-detail-grid, .buy-detail-columns'
const collections = '.buy-grid, .directory-grid, .buy-controls, .buy-order-filters'
const wrapRows = `.primary-scroll :is(.view-strip, .buy-section-head, .buy-panel-head,
  .buy-card-price, ${cardGrids}, ${collections})`

function measureRow(row: HTMLElement, bounds = row.getBoundingClientRect()) {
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
    width: (i: number) => {
      // In a two-to-one metric reflow the first value stays at the top.
      // Keep its trailing icon in step with the pane while its peers turn.
      if (i === 0 && wide.row.matches('.mg-metrics')) {
        const from = before.items[0].width
        return [rowTurn, 1 - rowTurn].map(t => from + t * (after.items[0].width - from) + 'px')
      }
      return stages.map(row => row.items[i].width * (row === wide ? scale : 1) + 'px')
    },
  }
}

function moveRow(before: Row, after: Row, duration: number, running: Set<() => void>) {
  const {row, items, height} = before
  const collection = row.matches(collections)
  const grid = collection || row.matches(cardGrids)
  const turn = !collection && grid ? cardTurn(before, after) : undefined
  const rows = collection || (!turn && row.matches('.mg-metrics')) ? collectionTurn(before, after) : undefined
  const reflow = grid ? turn || rows : Math.abs(height - after.height) >= .5
  if (!before.interrupted && !reflow) return
  const offsets = rows ? [0, rowTurn, 1 - rowTurn, 1] : turn ? [0, turn.at, 1] : undefined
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
    // Keep movement on the compositor even when a card also needs a new width.
    const resize = width !== end.width || sizes.some(size => size !== end.width + 'px')
      ? play(element, {width: [width + 'px', ...sizes, end.width + 'px']}, duration, 'in-out', undefined, offsets) : noop
    const move = from !== to || via.some(position => position !== to)
      ? play(element, {transform: [from, ...via, to]}, duration, 'in-out', undefined, offsets) : noop
    return () => {
      resize()
      move()
      Object.assign(element.style, original)
    }
  })
  const release = () => {
    row.removeAttribute('data-moving-row')
    stop.forEach(fn => fn())
    running.delete(cancel)
  }
  const via = rows ? [rows.height + 'px', rows.height + 'px'] : turn ? [turn.height + 'px'] : []
  const resize = play(row, {height: [height + 'px', ...via, after.height + 'px']},
    duration, 'in-out', release, offsets)
  const cancel = () => { resize(); release() }
  running.add(cancel)
}

export const mobileLayout: Layout = [
  {on: ['inbox-open'], surfaces: [
    ...notificationIcon,
    ['.primary-scroll > main, .view-bar > .content-column, .mobile-chat-bar, .mobile-relay-bar', 'opacity'],
  ]},
  {on: ['nav-open'], surfaces: [
    ['.sidebar', 'transform', 'opacity', 'visibility'], ['.side-scrim', 'opacity', 'visibility'],
  ]},
]
export const moduleNavigation: Layout = [
  {on: ['module-closed'], surfaces: [
    ['.nav-section-body', 'gridTemplateRows'], ['.nav-disclosure svg', 'transform'],
  ]},
]
export const settingSwitchMotion: Layout = [
  {on: ['is-on'], surfaces: [['.setting-switch', 'backgroundColor']]},
  {on: ['is-on', 'is-hovered'], surfaces: [['.setting-switch-dot', 'left', 'right']]},
]

type Sample = {
  element: HTMLElement | SVGElement
  style: CSSStyleDeclaration
  properties: Property[]
  from: string[]
}

function sampleSurfaces(root: HTMLElement, groups: Layout) {
  const samples: Sample[] = []
  for (const {surfaces} of groups) {
    for (const [selector, ...properties] of surfaces) {
      for (const element of root.querySelectorAll<HTMLElement | SVGElement>(selector)) {
        // Computed styles stay live. Copy only the starting values before the class change.
        const style = getComputedStyle(element)
        samples.push({element, style, properties, from: properties.map(property => style[property])})
      }
    }
  }
  return samples
}

const travelProperties = new Set<Property>(['width', 'gridTemplateRows', 'opacity', 'left', 'right'])

// CSS owns the endpoints, including breakpoint- and content-dependent dimensions.
// Finish both read passes before starting any of the synchronized effects.
export function useMotionClasses(root: RefObject<HTMLElement>, classes: Record<string, boolean>,
  layout: Layout, durationVariable: Timing = '--nav-duration-ms') {
  const previous = useRef<Layout | null>(null)
  const lastChange = useRef('')
  const moving = useRef<Layout>([])
  const running = useRef(new Set<() => void>())
  const fullTravel = useRef(0)
  useLayoutEffect(() => () => {
    running.current.forEach(cancel => cancel())
    running.current.clear()
  }, [layout])
  useLayoutEffect(() => {
    const node = root.current
    if (!node) return
    const changes = Object.keys(classes).filter(name => node.classList.contains(name) !== classes[name])
    // Never interpolate desktop measurements into the mobile layout or vice versa.
    const sameLayout = previous.current === layout
    previous.current = layout
    if (!changes.length) return

    // Include any surfaces still travelling when a second action interrupts the first.
    const interrupted = running.current.size > 0
    // A split-pane reversal doesn't resize the primary page. Avoid measuring
    // and reanimating its grids unless they were already moving.
    const groups = !sameLayout || !canAnimate() ? [] : layout.filter(group =>
      group.on.some(name => changes.includes(name)) || (interrupted && moving.current.includes(group)))
    moving.current = groups
    const before = sampleSurfaces(node, groups)
    const resizing = groups.some(group => group.reflow)
    const rows = resizing ? Array.from(node.querySelectorAll<HTMLElement>(wrapRows), row => measureRow(row)) : []
    const change = changes.join(' ')
    const reversing = interrupted && change === lastChange.current
    lastChange.current = change
    running.current.forEach(cancel => cancel())
    running.current.clear()
    for (const name of changes) node.classList.toggle(name, classes[name])

    const frames: {element: Sample['element']; tracks: Tracks; offset?: number[]}[] = []
    let distance: number | undefined
    for (const {element, style, properties, from} of before) {
      // Keep names and timestamps in their expanded layout while the sidebar
      // clips the list. A reversal starts at the already held content width.
      if (element.matches('.contact-list')) {
        const width = classes['pane-open'] ? from[0] : style.width
        frames.push({element, tracks:{width:[width, width]}})
        continue
      }
      // Mixing layout or visibility into a transform/opacity effect forces
      // the browser to repaint the moving layer on every frame.
      // A start-only keyframe follows the live CSS destination as the
      // viewport or sidebar is resized, avoiding a snap on the last frame.
      const offset = element.matches('.side-pane, .work-body, .sidebar, .sidebar-resizer') ? [0] : undefined
      let composite: Tracks | undefined
      let layout: Tracks | undefined
      for (let i = 0; i < properties.length; i++) {
        const property = properties[i]
        const to = style[property]
        if (from[i] === to) continue
        if (distance === undefined && travelProperties.has(property)) {
          distance = Math.abs(parseFloat(to) - parseFloat(from[i]))
        }
        const tracks = property === 'opacity' || property === 'transform' ? (composite ??= {}) : (layout ??= {})
        tracks[property] = offset ? [from[i]] : [from[i], to]
      }
      if (composite) frames.push({element, tracks: composite, offset})
      if (layout) frames.push({element, tracks: layout, offset})
    }
    if (!frames.length) return

    // Scale a reversal to the distance left. Either switch edge can be stationary.
    if (!reversing) fullTravel.current = distance ?? 0
    const fraction = fullTravel.current > 0 ? Math.min(1, (distance ?? 0) / fullTravel.current) : 1
    const hoverOnly = layout === settingSwitchMotion && change === 'is-hovered'
    const duration = seconds(node, hoverOnly ? '--switch-hover-ms' : durationVariable) * fraction
    if (duration <= 0) return
    const targets = rows.map(({row, height, interrupted}) => {
      const bounds = row.getBoundingClientRect()
      // A single-line toolbar stays in normal flow when its height is unchanged.
      if (!interrupted && Math.abs(height - bounds.height) < .5 && !row.matches(cardGrids + ', ' + collections)) return
      return measureRow(row, bounds)
    })
    targets.forEach((target, i) => {
      if (target) moveRow(rows[i], target, duration, running.current)
    })
    for (const {element, tracks, offset} of frames) {
      const cancel = play(element, tracks, duration, 'in-out', () => running.current.delete(cancel), offset)
      running.current.add(cancel)
    }
  }, [root, classes, layout, durationVariable])
}
