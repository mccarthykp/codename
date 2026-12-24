import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { canAnimate, play, seconds } from './motion'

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
  }, [children, exiting, finished, onExited])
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
    node.style.opacity = exit ? '0' : ''
    const target = exit ? '0' : '1'
    const duration = seconds(node, exit ? '--overlay-exit-ms' : '--overlay-enter-ms') *
      Math.abs(Number(opacity.current) - Number(target))
    let pending = true
    const cancel = play(node, {opacity: [opacity.current, target]}, duration, 'out', () => {
      pending = false
      opacity.current = target
      exit?.()
    })
    return () => {
      // Only interrupted fades need to sample the current frame.
      if (!pending) return
      opacity.current = getComputedStyle(node).opacity
      cancel()
    }
  }, [ref, exit])
  // An interrupted exit can reopen the same mounted overlay.
  return !exit
}

// Retain an inert editor only through its close. Animate the clip, never scale its contents.
function DisclosureBody({children, appear}: {children: ReactNode; appear: boolean}) {
  const ref = useRef<HTMLDivElement>(null)
  const exit = useContext(ExitContext)
  const [animateOnMount] = useState(appear)
  const height = useRef(0)
  useLayoutEffect(() => {
    const node = ref.current!
    node.inert = Boolean(exit)
    if (!canAnimate()) return exit?.()
    const full = node.scrollHeight
    if (!exit && !animateOnMount) height.current = full
    const target = exit ? 0 : full
    const duration = seconds(node, '--disclosure-duration-ms') * Math.min(1, Math.abs(target - height.current) / (full || 1))
    node.style.height = exit ? '0px' : ''
    const cancel = play(node, {height: [height.current + 'px', target + 'px']}, duration, 'in-out', exit ?? undefined)
    return () => {
      if (node.isConnected) height.current = node.getBoundingClientRect().height
      cancel()
    }
  }, [exit, animateOnMount])
  return <div ref={ref} aria-hidden={exit ? true : undefined} className="disclosure-body">{children}</div>
}

export function Disclosure({open, children, animateInitial = true}: {
  open: boolean
  children: ReactNode
  animateInitial?: boolean
}) {
  // A control already visible when its enclosing menu appears should participate
  // in that menu's fade. Only later changes need to animate the height.
  const mounted = useRef(false)
  useLayoutEffect(() => { mounted.current = true }, [])
  return <OverlayPresence>{open && <DisclosureBody appear={animateInitial || mounted.current}>
    {children}
  </DisclosureBody>}</OverlayPresence>
}
