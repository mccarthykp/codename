import { useCallback, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { OrgChartNode } from '../../core'
import { createOrgCamera, type Point } from './orgCamera'

function gesture(touches: Map<number, Point>) {
  const [a, b] = touches.values()
  if (!b) return {...a, distance: 0}
  return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y)}
}

const pillWidth = 240
const gridStep = 20
const inset = 20
const initial = {left:0, top:0, right:0, bottom:0, center:{x:0, y:0}}

function bounds(nodes: readonly OrgChartNode[]) {
  if (!nodes.length) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const {x, y} of nodes) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return {x:(minX + maxX) / 2, y:(minY + maxY) / 2, width:maxX - minX, height:maxY - minY}
}

export function useOrgViewport(saved: readonly OrgChartNode[], mobile: boolean) {
  const chart = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const tools = useRef<HTMLDivElement>(null)
  const fitButton = useRef<HTMLButtonElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const camera = useRef<ReturnType<typeof createOrgCamera>>()
  const frame = useRef(initial)
  const [pill, setPill] = useState({width:0, height:0})
  // The stored layout uses a 240-unit pill. Keep the same relative spacing
  // when the user changes their text size.
  const unit = pill.width ? pill.width / pillWidth : 1
  const nodes = useMemo(() => unit === 1 ? saved : saved.map(node =>
    ({...node, x:node.x * unit, y:node.y * unit})), [saved, unit])
  const extent = useMemo(() => bounds(saved), [saved])
  const fit = useCallback(() => camera.current?.fit(), [])

  useLayoutEffect(() => {
    const surface = viewport.current!, control = mobile ? surface : chart.current!
    const view = createOrgCamera(surface, world.current!, mobile)
    camera.current = view
    function wheel(event: WheelEvent) {
      if (event.defaultPrevented || event.metaKey || (mobile && event.ctrlKey)) return
      const mode = event.deltaMode
      if (!event.deltaY) return
      const list = event.target instanceof Element && event.target.closest('.org-results, .org-queue')
      if (list && list.scrollHeight > list.clientHeight) return
      event.preventDefault()
      const rect = surface.getBoundingClientRect()
      const anchor = {x:event.clientX - rect.left, y:event.clientY - rect.top}
      // Browsers deliver trackpad pinches as small Ctrl+wheel deltas.
      const pixels = mode === WheelEvent.DOM_DELTA_PAGE ? rect.height : mode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
      view.zoom(anchor, anchor, Math.exp(-event.deltaY * pixels * (event.ctrlKey ? .01 : .002)))
    }
    control.addEventListener('wheel', wheel, {passive:false})
    return () => {
      control.removeEventListener('wheel', wheel)
      view.dispose()
      camera.current = undefined
    }
  }, [mobile])

  useLayoutEffect(() => {
    const surface = viewport.current!, person = world.current!, button = fitButton.current!, tray = tools.current!
    const view = camera.current!
    function measure() {
      const {clientWidth, clientHeight} = surface
      // The mobile inbox hides the chart without unmounting it.
      if (!clientWidth || !clientHeight) {
        view.hide()
        return
      }
      const width = person.offsetWidth, height = person.offsetHeight
      const unit = width / pillWidth
      // Fit alongside a tall queue or below a short one, clear of pinned controls.
      const beside = tray.offsetHeight > clientHeight / 3 && tray.offsetWidth < clientWidth / 2
      const left = inset + (beside ? tray.offsetLeft + tray.offsetWidth : 0)
      const top = inset + (beside ? 0 : tray.offsetTop + tray.offsetHeight)
      const right = clientWidth - inset, bottom = button.offsetTop - inset
      const center = {x:(left + right) / 2, y:(top + bottom) / 2}
      // Allow an outside bend above or below side-by-side nodes.
      const scale = extent ? Math.min(1.5, Math.max(1, right - left) / (extent.width * unit + width),
        Math.max(1, bottom - top) / (extent.height * unit + height + 64)) : 1
      const fitted = {x:center.x - (extent?.x ?? 0) * unit * scale,
        y:center.y - (extent?.y ?? 0) * unit * scale, scale}

      // Keep a manually positioned chart centered through a window resize,
      // but don't shift it when a queued pill is dragged onto the chart.
      const previous = frame.current
      frame.current = {left, top, right, bottom, center}
      setPill(current => current.width === width && current.height === height ? current : {width, height})
      view.resize(fitted, gridStep * unit, {x:(right - previous.right) / 2, y:(bottom - previous.bottom) / 2})
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [surface, person, button, tray]) observer.observe(el)
    return () => observer.disconnect()
  }, [extent, mobile])

  function pointer(event: PointerEvent) {
    const rect = viewport.current!.getBoundingClientRect()
    return {x: event.clientX - rect.left, y: event.clientY - rect.top}
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointers.current.size >= 2) return
    camera.current!.stop()
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, pointer(event))
  }

  function onPointerMove(event: PointerEvent) {
    const active = pointers.current
    if (!active.has(event.pointerId)) return
    const before = gesture(active)
    active.set(event.pointerId, pointer(event))
    const after = gesture(active)
    const factor = before.distance && after.distance ? after.distance / before.distance : 1
    camera.current!.zoom(before, after, factor, false)
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    const {center} = frame.current
    const view = camera.current!
    switch (event.key) {
      case 'ArrowUp': view.focus({...view.position, y:view.position.y + 48}); break
      case 'ArrowDown': view.focus({...view.position, y:view.position.y - 48}); break
      case 'ArrowLeft': view.focus({...view.position, x:view.position.x + 48}); break
      case 'ArrowRight': view.focus({...view.position, x:view.position.x - 48}); break
      case '+': case '=': view.zoom(center, center, 1.25); break
      case '-': view.zoom(center, center, .8); break
      default: return
    }
    event.preventDefault()
  }

  const release = (event: PointerEvent) => { pointers.current.delete(event.pointerId) }
  return {nodes, unit, grid:gridStep * unit, pill, frame, camera, fit, pointer, chart, world, tools, fitButton,
    surface: {ref: viewport, onKeyDown, onPointerDown, onPointerMove,
      onPointerUp: release, onPointerCancel: release, onLostPointerCapture: release}}
}
