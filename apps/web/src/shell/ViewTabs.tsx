import { createContext, useContext, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { CountBadge } from '../design/controls'

export const ViewTabsHost = createContext<{
  host: HTMLDivElement | null
  getScroll: () => HTMLElement | null
} | null>(null)

// Respond to wrapping and text size without updating styles on every frame
// of a horizontal pane animation.
export function observeHeight(node: HTMLElement, scroll: HTMLElement, property: string) {
  let height = -1
  const measure = () => {
    const next = node.offsetHeight
    if (next === height) return
    height = next
    scroll.style.setProperty(property, next + 'px')
  }
  measure()
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
  observer?.observe(node, {box: 'border-box'})
  if (!observer) window.addEventListener('resize', measure)
  return () => {
    observer?.disconnect()
    if (!observer) window.removeEventListener('resize', measure)
    scroll.style.removeProperty(property)
  }
}

// Render each view's controls in the sticky strip at the start of the scrollport.
type ViewOption<T> = T | {value: T; label: string; count?: number}

// Some browsers leave a partially visible tab behind the strip's edge fade
// when focus moves with Tab. Use the same inset for focus and selection.
function revealTab(tab?: HTMLElement | null) {
  const strip = tab?.parentElement
  if (tab && strip && strip.scrollWidth > strip.clientWidth) {
    tab.scrollIntoView({inline: 'nearest', block: 'nearest'})
  }
}

export function ViewTabs<T extends string>({label, selection, options, onSelect}: {
  label: string; selection: T; options: readonly ViewOption<T>[]; onSelect: (value: T) => void
}) {
  const layout = useContext(ViewTabsHost)
  const host = layout?.host
  const getScroll = layout?.getScroll
  useLayoutEffect(() => {
    const scroll = getScroll?.()
    if (!scroll || !host) return
    // A focused control must clear the strip, including wrapped rows.
    const stop = observeHeight(host, scroll, '--pill-height')
    const target = scroll === document.documentElement ? document : scroll
    const fade = () => {
      const depth = Math.min(56, Math.max(0, scroll.scrollTop)) + 'px'
      if (host.style.getPropertyValue('--edge-depth') !== depth) host.style.setProperty('--edge-depth', depth)
    }
    target.addEventListener('scroll', fade)
    fade()
    return () => {
      stop()
      target.removeEventListener('scroll', fade)
      host.style.removeProperty('--edge-depth')
    }
  }, [host, getScroll])
  useLayoutEffect(() => {
    getScroll?.()?.scrollTo(0, 0)
    revealTab(host?.querySelector<HTMLElement>('[aria-pressed=true]'))
  }, [selection, getScroll, host])
  return host && createPortal(<div className="content-column">
    <nav className="view-strip" aria-label={label} onFocus={event => {
      if (event.target.matches(':focus-visible')) revealTab(event.target)
    }}>
      {options.map(option => {
        const item = typeof option === 'string' ? {value:option, label:option, count:undefined} : option
        return <button key={item.value} type="button" aria-pressed={selection === item.value} onClick={() => onSelect(item.value)}>
          <span>{item.label}</span>{item.count != null && <CountBadge value={item.count}/>}
        </button>
      })}
    </nav>
  </div>, host)
}
