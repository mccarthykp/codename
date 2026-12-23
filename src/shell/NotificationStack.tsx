import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { threadPeer } from './threadSettings'
import { preferences, restored, subscribeRelay } from './relayClient'
import { isMessage, type Notice, type User } from '../core'
import { UserAvatar } from './UserAvatar'
import { destination, useNoticeActions, type InboxProps } from './Inbox'
import { canAnimate, play, seconds, type Tracks } from './motion'

const displayMs = 5000
type Card = { notice: Notice; position: 'front' | 'back' | 'fade' | 'return'; fromOrigin: boolean }

function active(card: Card) {
  return card.position === 'front' || card.position === 'back'
}

function arrange(previous: Card[], notices: Notice[]): Card[] {
  const live = previous.filter(active)
  const cards: Card[] = notices.map((notice, index) => ({
    notice, position: index === 0 ? 'front' : 'back', fromOrigin: live.length === 0,
  }))
  // Keep just the outgoing layer until its fade finishes, even during a burst.
  const outgoing = live.find(card => !notices.some(n => n.id === card.notice.id))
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

// A modal makes its siblings inert, regardless of z-index. Keep the same
// live region and cards mounted, moving only their host into the front dialog.
// A manual popover clears clipping/backdrops without stealing keyboard focus.
function useAlertSurface(active: boolean) {
  const [host] = useState(() => {
    const node = document.createElement('div')
    node.className = 'alert-surface'
    return node
  })
  useLayoutEffect(() => {
    const home = document.querySelector('.workspace')!
    home.append(host)
    return () => host.remove()
  }, [host])

  useLayoutEffect(() => {
    if (!active) return
    const home = document.querySelector('.workspace')!
    const popover = typeof host.showPopover === 'function'
    if (popover) host.popover = 'manual'
    function place(raise = false) {
      const dialogs = document.querySelectorAll('dialog[open]:not([inert])')
      const target = dialogs[dialogs.length - 1] ?? home
      if (host.parentElement !== target) target.append(host)
      if (popover && host.isConnected) {
        if (raise && host.matches(':popover-open')) host.hidePopover()
        if (!host.matches(':popover-open')) host.showPopover()
      }
    }
    // Dialog open/close covers nested confirmations, previews and Settings.
    const observer = new MutationObserver(() => place())
    observer.observe(document.body, {subtree:true, attributes:true, attributeFilter:['open','inert']})
    function onTopLayer(event: Event) {
      if (popover && event.target instanceof HTMLElement && !event.target.matches('.alert-surface') &&
          event.target.matches('[popover]:popover-open')) place(true)
    }
    document.addEventListener('toggle', onTopLayer, true)
    place()
    return () => {
      observer.disconnect()
      document.removeEventListener('toggle', onTopLayer, true)
      if (popover && host.matches(':popover-open')) host.hidePopover()
      host.removeAttribute('popover')
      if (home.isConnected && host.parentElement !== home) home.append(host)
    }
  }, [active, host])
  return host
}

export const NotificationStack = memo(function NotificationStack(props: InboxProps & {
  mobile: boolean; bell?: RefObject<HTMLButtonElement>; hideNotifications?: boolean
}) {
  const {state, feed, mobile, bell, hideNotifications} = props
  const {items: notifications, unread} = useSyncExternalStore(subscribeRelay, feed.read)
  const flags = useSyncExternalStore(subscribeRelay, preferences(props.userId).get)
  const {open, error} = useNoticeActions(props)
  const [cards, setCards] = useState<Card[]>([])
  const surface = useAlertSurface(!!cards.length || !!error)
  useBellFade(bell, cards.length > 0)
  // Mount with a baseline for this account each time the inbox closes. Saved
  // unread notices and updates to existing records are not new deliveries.
  const previous = useRef(notifications)
  useLayoutEffect(() => {
    const known = previous.current === notifications ? null : new Set(previous.current.map(n => n.id))
    previous.current = notifications
    // Within the mobile inbox, operational updates arrive in the list. Keep
    // listening for messages and never replay old arrivals on closing the inbox.
    const covered = hideNotifications && document.querySelector('dialog[open], .workspace.nav-open')
    const muted = (notice:Notice) => isMessage(notice) && flags.get(threadPeer(notice))?.muted
    const eligible = unread.filter(n => isMessage(n) ? !muted(n) : !hideNotifications || covered)
    const arrivals = known ? eligible.filter(n => !known.has(n.id) && !restored(n)) : []
    setCards(current => {
      // A departed member should never keep an outgoing group alert, even
      // when a read-only copy of the same message remains in the history.
      const hidden = ({notice}:Card) => muted(notice) || notice.kind === 'chat' && notice.groupId &&
        !notifications.some(item => item.id === notice.id && item.kind === 'chat' && !item.left)
      const allowed = current.some(hidden) ? current.filter(card => !hidden(card)) : current
      const live = allowed.filter(active)
      const kept = live.flatMap(c => {
        const notice = eligible.find(item => item.id === c.notice.id)
        return notice ? [notice] : []
      })
      const next = [...arrivals, ...kept].slice(0, mobile ? 1 : 2)
      if (allowed === current && !arrivals.length && next.length === live.length) {
        if (next.every((notice,i) => notice.message === live[i].notice.message)) return current
        return current.map(card => ({...card,notice:next.find(n => n.id === card.notice.id) ?? card.notice}))
      }
      return arrange(allowed, next)
    })
  }, [notifications, unread, mobile, hideNotifications, flags])

  const dismiss = useCallback((id: string) => {
    setCards(current => arrange(current, current.filter(c =>
      active(c) && c.notice.id !== id).map(c => c.notice)))
  }, [])
  const remove = useCallback((id: string) => {
    setCards(current => current.filter(c => c.notice.id !== id))
  }, [])

  return createPortal(<div className={bell || mobile ? 'notification-stack' : 'notification-stack message-stack'}
    aria-live="polite" aria-relevant="additions">
    {cards.slice().reverse().map(card => {
      const {label, sender} = destination(card.notice, state)
      return <NotificationCard key={card.notice.id} card={card} label={label} sender={sender}
        mobile={mobile} dismiss={dismiss} remove={remove} view={open} />
    })}
    {error && <span role="alert">{error}</span>}
  </div>, surface)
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
      // Only an empty stack enters from its origin. New cards fade over the moving back card.
      const start = frame.current?.transform ?? (card.fromOrigin ? style.getPropertyValue('--toast-enter').trim() : 'none')
      const end = position === 'return' ? style.getPropertyValue('--toast-exit').trim() : style.transform
      if (start !== end) tracks.transform = [start, end]
    }
    // An already transparent card can leave immediately, even if its position changed.
    const animate = tracks.opacity || (tracks.transform && !leaving)
    const cancel = play(node, tracks, animate ? duration : 0, 'out', leaving ? () => remove(notice.id) : undefined)
    return () => {
      frame.current = {opacity: style.opacity, transform: mobile ? 'none' : style.transform}
      cancel()
    }
  }, [position, mobile, front, leaving, notice.id, remove, card.fromOrigin])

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
