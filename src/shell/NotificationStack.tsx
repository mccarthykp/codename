import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { X } from 'lucide-react'
import { repository, type Notice } from '../core'
import { destination, useNoticeActions, type InboxProps } from './Inbox'
import { play, seconds } from './motion'

const displayMs = 5000
type Card = { notice: Notice; position: 'front' | 'back' | 'fade' | 'return'; fromBell: boolean }

function active(card: Card) {
  return card.position === 'front' || card.position === 'back'
}

function arrange(previous: Card[], notices: Notice[]): Card[] {
  const live = previous.filter(active)
  const cards: Card[] = notices.map((notice, index) => ({
    notice, position: index === 0 ? 'front' : 'back', fromBell: live.length === 0,
  }))
  // Keep just the outgoing layer until its fade finishes, even during a burst.
  const outgoing = live.find(card => !notices.includes(card.notice))
  if (outgoing) {
    const leaving: Card = {...outgoing, position: cards.length ? 'fade' : 'return'}
    if (outgoing.position === 'front' && cards[0]?.notice === live[1]?.notice) cards.unshift(leaving)
    else cards.push(leaving)
  }
  return cards
}

// Fade the whole control, including the unread dot, independently of the
// bell-to-caret animation. The shortcut can still open the inbox while covered.
function useBellFade(bell: RefObject<HTMLButtonElement>, covered: boolean) {
  const opacity = useRef('1')
  useLayoutEffect(() => {
    const node = bell.current
    if (!node) return
    const target = covered ? '0' : '1'
    node.style.opacity = target
    if (covered) node.tabIndex = -1
    const cancel = play(node, 'opacity', opacity.current, target,
      seconds(node, covered ? '--overlay-exit-ms' : '--overlay-enter-ms'), 'easeOut')
    return () => {
      opacity.current = getComputedStyle(node).opacity
      cancel()
      node.style.opacity = ''
      node.removeAttribute('tabindex')
    }
  }, [bell, covered])
}

export function NotificationStack(props: InboxProps & {mobile: boolean; bell: RefObject<HTMLButtonElement>}) {
  const {userId, mobile, bell} = props
  const state = useSyncExternalStore(repository.subscribe, repository.getSnapshot)
  const {open, error} = useNoticeActions(props)
  const [cards, setCards] = useState<Card[]>([])
  useBellFade(bell, !mobile && cards.length > 0)
  // Mount with a baseline for this account each time the inbox closes. Saved
  // unread notices and updates to existing records are not new deliveries.
  const previous = useRef(state.notifications)
  useLayoutEffect(() => {
    const known = new Set(previous.current.map(n => n.id))
    previous.current = state.notifications
    const unread = state.notifications.filter(n => n.userId === userId && !n.read)
    const arrivals = unread.filter(n => !known.has(n.id))
    const ids = new Set(unread.map(n => n.id))
    setCards(current => {
      const live = current.filter(active)
      const kept = live.map(c => c.notice).filter(n => ids.has(n.id))
      const next = [...arrivals, ...kept].slice(0, mobile ? 1 : 2)
      if (!arrivals.length && next.length === live.length) return current
      return arrange(current, next)
    })
  }, [state.notifications, userId, mobile])

  const dismiss = useCallback((id: string) => {
    setCards(current => arrange(current, current.filter(c =>
      active(c) && c.notice.id !== id).map(c => c.notice)))
  }, [])
  const remove = useCallback((id: string) => {
    setCards(current => current.filter(c => c.notice.id !== id))
  }, [])

  return <div className="notification-stack" aria-live="polite" aria-relevant="additions">
    {cards.slice().reverse().map(card => <NotificationCard key={card.notice.id} card={card}
      label={destination(card.notice, state).label} mobile={mobile} dismiss={dismiss} remove={remove}
      view={() => { dismiss(card.notice.id); open(card.notice) }} />)}
    {error && <span role="alert">{error}</span>}
  </div>
}

type CardProps = {
  card: Card
  label: string
  mobile: boolean
  dismiss: (id: string) => void
  remove: (id: string) => void
  view: () => void
}

function NotificationCard({card, label, mobile, dismiss, remove, view}: CardProps) {
  const {notice, position} = card
  const front = position === 'front'
  const leaving = position === 'fade' || position === 'return'
  const ref = useRef<HTMLDivElement>(null)
  const frame = useRef<{opacity: string; transform: string} | null>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const paused = front && ((!mobile && hovered) || focused)

  useEffect(() => {
    if (leaving || paused) return
    const timer = window.setTimeout(() => dismiss(notice.id), displayMs)
    return () => window.clearTimeout(timer)
  }, [notice.id, leaving, paused, dismiss])

  useLayoutEffect(() => {
    const node = ref.current!
    node.dataset.position = position
    node.inert = !front
    // Preserve an outgoing layer's offset while it crossfades behind the new card.
    node.style.transform = position === 'fade' && !mobile ? frame.current?.transform ?? '' : ''
    const style = getComputedStyle(node)
    const duration = seconds(node, leaving ? '--overlay-exit-ms' : '--nav-duration-ms')
    const bell = style.getPropertyValue('--toast-origin').trim()
    const start = frame.current ?? {opacity: '0', transform: card.fromBell ? bell : 'none'}
    const target = position === 'return' ? bell : style.transform
    const move = mobile ? null : play(node, 'transform', start.transform, target, duration, 'easeOut')
    const fade = play(node, 'opacity', start.opacity, style.opacity, duration, 'easeOut',
      leaving ? () => remove(notice.id) : undefined)
    return () => {
      frame.current = {opacity: style.opacity, transform: style.transform}
      move?.()
      fade()
    }
  }, [position, mobile, front, leaving, notice.id, remove])

  // Reading or dismissing a banner should leave the current editing position alone.
  return <div ref={ref} className="notification-card"
    onMouseDown={event => { if (!(event.target as Element).closest('.notification-action')) event.preventDefault() }}
    onPointerEnter={event => { if (!mobile && event.pointerType === 'mouse') setHovered(true) }}
    onPointerLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)}
    onBlur={() => setFocused(false)}>
    <div className="notification-view">
      <span><strong>{label}</strong><span>{notice.message}</span></span>
      <button type="button" className="notification-action" onClick={view}>View</button>
    </div>
    <button type="button" className="notification-dismiss" aria-label="Dismiss notification"
      onClick={() => dismiss(notice.id)}><X size={12} aria-hidden="true" /></button>
  </div>
}
