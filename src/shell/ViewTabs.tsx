import { createContext, useContext, useLayoutEffect, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { CountBadge } from '../design/controls'

export const ViewTabsHost = createContext<{
  host: HTMLDivElement | null
  scrollRef: RefObject<HTMLDivElement>
} | null>(null)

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
  const scrollRef = layout?.scrollRef
  // Reserve room for wrapped pills when the browser scrolls a focused control into view.
  useLayoutEffect(() => {
    const scroll = scrollRef?.current
    if (!scroll || !host) return
    // Pane animations resize the strip horizontally on every frame. Update the
    // inherited scroll inset only when the pills actually change rows.
    let height = -1
    const measure = () => {
      const next = host.offsetHeight
      if (next === height) return
      height = next
      scroll.style.setProperty('--pill-height', next + 'px')
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(host)
    if (!observer) window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', measure)
      scroll.style.removeProperty('--pill-height')
    }
  }, [host, scrollRef])
  useLayoutEffect(() => {
    scrollRef?.current?.scrollTo(0, 0)
    revealTab(host?.querySelector<HTMLElement>('[aria-pressed=true]'))
  }, [selection, scrollRef, host])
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
