import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { X } from 'lucide-react'
import { repository, type Notice, type User } from '../core'
import { UserAvatar } from './UserAvatar'
import { destination, useNoticeActions, type InboxProps } from './Inbox'
import { canAnimate, play, seconds, type Tracks } from './motion'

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
function useBellFade(bell: RefObject<HTMLButtonElement> | undefined, covered: boolean) {
  const opacity = useRef('1')
  useLayoutEffect(() => {
    const node = bell?.current
    if (!node) return
    const target = covered ? '0' : '1'
    if (!covered && opacity.current === target) return
    node.style.opacity = target
    if (covered) node.tabIndex = -1
    const duration = canAnimate() && opacity.current !== target
      ? seconds(node, covered ? '--overlay-exit-ms' : '--overlay-enter-ms') : 0
    const cancel = play(node, {opacity: [opacity.current, target]}, duration, 'out', () => {
      opacity.current = target
    })
    return () => {
      if (opacity.current !== target) opacity.current = getComputedStyle(node).opacity
      cancel()
      node.style.opacity = ''
      node.removeAttribute('tabindex')
    }
  }, [bell, covered])
}

export const NotificationStack = memo(function NotificationStack(props: InboxProps & {
  mobile: boolean; bell?: RefObject<HTMLButtonElement>; hideNotifications?: boolean
}) {
  const {state, feed, mobile, bell, hideNotifications} = props
  const {items: notifications, unread} = useSyncExternalStore(repository.subscribe, feed.read)
  const {open, error} = useNoticeActions(props)
  const [cards, setCards] = useState<Card[]>([])
  useBellFade(bell, cards.length > 0)
  // Mount with a baseline for this account each time the inbox closes. Saved
  // unread notices and updates to existing records are not new deliveries.
  const previous = useRef(notifications)
  useLayoutEffect(() => {
    const known = previous.current === notifications ? null : new Set(previous.current.map(n => n.id))
    previous.current = notifications
    // Within the mobile inbox, operational updates arrive in the list. Keep
    // listening for messages and never replay old arrivals on closing the inbox.
    const eligible = hideNotifications ? unread.filter(n => n.kind === 'skills') : unread
    const arrivals = known ? eligible.filter(n => !known.has(n.id)) : []
    setCards(current => {
      const live = current.filter(active)
      const kept = live.map(c => c.notice).filter(n => eligible.some(item => item.id === n.id))
      const next = [...arrivals, ...kept].slice(0, mobile ? 1 : 2)
      if (!arrivals.length && next.length === live.length) return current
      return arrange(current, next)
    })
  }, [notifications, unread, mobile, hideNotifications])

  const dismiss = useCallback((id: string) => {
    setCards(current => arrange(current, current.filter(c =>
      active(c) && c.notice.id !== id).map(c => c.notice)))
  }, [])
  const remove = useCallback((id: string) => {
    setCards(current => current.filter(c => c.notice.id !== id))
  }, [])

  return <div className={bell || mobile ? 'notification-stack' : 'notification-stack message-stack'}
    aria-live="polite" aria-relevant="additions">
    {cards.slice().reverse().map(card => {
      const {label, sender} = destination(card.notice, state)
      return <NotificationCard key={card.notice.id} card={card} label={label} sender={sender}
        mobile={mobile} dismiss={dismiss} remove={remove} view={open} />
    })}
    {error && <span role="alert">{error}</span>}
  </div>
})

type CardProps = {
  card: Card
  label: string
  sender?: User
  mobile: boolean
  dismiss: (id: string) => void
  remove: (id: string) => void
  view: (notice: Notice) => void
}

const NotificationCard = memo(function NotificationCard({card, label, sender, mobile, dismiss, remove, view}: CardProps) {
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
    const duration = canAnimate() ? seconds(node, leaving ? '--overlay-exit-ms' : '--nav-duration-ms', style) : 0
    const from = frame.current?.opacity ?? '0'
    const to = style.opacity
    const tracks: Tracks = {}
    if (from !== to) tracks.opacity = [from, to]
    if (!mobile && duration) {
      const bell = style.getPropertyValue('--toast-origin').trim()
      const start = frame.current?.transform ?? (card.fromBell ? bell : 'none')
      const end = position === 'return' ? bell : style.transform
      if (start !== end) tracks.transform = [start, end]
    }
    // An already transparent card can leave immediately, even if its position changed.
    const animate = tracks.opacity || (tracks.transform && !leaving)
    const cancel = play(node, tracks, animate ? duration : 0, 'out', leaving ? () => remove(notice.id) : undefined)
    return () => {
      frame.current = {opacity: style.opacity, transform: mobile ? 'none' : style.transform}
      cancel()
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
      {!mobile && sender && <UserAvatar user={sender}/>}
      <span className="notification-text"><strong>{label}</strong><span>{notice.message}</span></span>
      <button type="button" className="notification-action" onClick={() => { dismiss(notice.id); view(notice) }}>View</button>
    </div>
    <button type="button" className="notification-dismiss" aria-label="Dismiss notification"
      onClick={() => dismiss(notice.id)}><X size={12} aria-hidden="true" /></button>
  </div>
})
