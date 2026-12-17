import { createContext, useContext, useLayoutEffect, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

export const ViewTabsHost = createContext<{
  host: HTMLDivElement | null
  scrollRef: RefObject<HTMLDivElement>
} | null>(null)

// Render each view's controls in the sticky strip at the start of the scrollport.
export function ViewTabs({label, selection, children}: {label: string, selection: string, children: ReactNode}) {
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
    const selected = host?.querySelector<HTMLElement>('[aria-pressed=true]')
    const strip = selected?.parentElement
    if (strip && selected && strip.scrollWidth > strip.clientWidth) {
      selected.scrollIntoView({inline: 'nearest', block: 'nearest'})
    }
  }, [selection, scrollRef, host])
  return host && createPortal(<div className="content-column">
    <nav className="view-strip" aria-label={label}>{children}</nav>
  </div>, host)
}
