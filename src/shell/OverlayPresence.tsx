import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { canAnimate, play } from './motion'

const ExitContext = createContext<(() => void) | null>(null)

// Keep the last committed overlay mounted until its exit animation finishes.
// Native dialogs stay in the top layer, blocking clicks through the fading scrim.
export function OverlayPresence({children, onExited}: {children: ReactNode; onExited?: () => void}) {
  const previous = useRef<ReactNode>(null)
  const [finished, setFinished] = useState(false)
  const finish = useCallback(() => setFinished(true), [])
  const exiting = !children && previous.current && !finished && canAnimate()
  useLayoutEffect(() => {
    if (exiting) return
    if (!children && previous.current) onExited?.()
    previous.current = children
    if (finished) setFinished(false)
  })
  return <ExitContext.Provider value={exiting ? finish : null}>
    {exiting ? previous.current : children}
  </ExitContext.Provider>
}

export function useOverlayFade(ref: RefObject<HTMLElement>) {
  const exit = useContext(ExitContext)
  const opacity = useRef('0')
  useLayoutEffect(() => {
    const node = ref.current!
    node.inert = Boolean(exit)
    if (!canAnimate()) return exit?.()
    const cancel = play(node, 'opacity', opacity.current, exit ? '0' : '1',
      exit ? .12 : .16, 'easeOut', exit ?? undefined)
    return () => {
      // Reverse a quick dismissal or reopen from the frame currently on screen.
      opacity.current = getComputedStyle(node).opacity
      cancel()
    }
  }, [ref, exit])
}
