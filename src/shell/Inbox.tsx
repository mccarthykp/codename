import { Button, CountBadge, IconButton } from '../design/controls'
import { Card } from '../design/patterns'
import { threadPeer, type ThreadFlags } from './threadSettings'
import { preferences, connectedMessages, connectionStatus, markNotices, mergeNewest, newestFirst, subscribeRelay } from './relayClient'
import { useShortcut } from './KeyBindings'
import { MotionList } from './MotionList'
import { lazy, Suspense, memo, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Bell, Box, CheckCheck, ClipboardCheck, Landmark, ListFilter, MessageCircle, Package, SlidersHorizontal, UserRound } from 'lucide-react'
import { SelectControl } from './SelectControl'
import { can, isMessage, isSentMessage, repository, type Message, type Notice, type SkillNoticeLink, type State } from '../core'

export interface InboxProps {
  state: State
  feed: ReturnType<typeof createNotificationFeed>
  userId: string
  navigate: (path: string) => void
  openSettings: (page: 'Profile') => void
  panel?: boolean
}

// Project the same stored events into independent inboxes, including existing demos.
// Only the single mobile banner needs both channels in arrival order.
export function createNotificationFeed(userId: string, channel: 'notifications' | 'messages' | 'all' = 'notifications') {
  // Project the shared group record for this viewer without mutating the
  // stored recipient, which also owns the original attachment keys.
  const projections = new WeakMap<Notice, Notice>()
  function forViewer(entry:Notice):Notice {
    if (entry.kind !== 'chat' || !entry.groupId || entry.senderId === userId || !entry.participants?.includes(userId)) return entry
    const cached = projections.get(entry)
    if (cached) return cached
    // Older demo groups only recorded the inviter as a reader on additions.
    const projected = {...entry,userId,read:!!entry.deleted || entry.addedId !== undefined || !!entry.readBy?.includes(userId)}
    projections.set(entry,projected)
    return projected
  }
  let source: Notice[] | undefined
  let previous: Notice[] | undefined
  let settings:Map<string,ThreadFlags> | undefined
  let count = 0
  let feed: {items: Notice[]; unread: Notice[]; sent: Message[]} = {items: [], unread: [], sent: []}
  function read() {
    const {notifications, leftChats} = repository.getSnapshot()
    const remote = channel === 'notifications' ? undefined : connectedMessages(userId)
    // Connected history and demo departure snapshots are already projected for this viewer.
    const history = remote ?? (channel === 'messages' ? leftChats?.[userId] : undefined)
    const flags = channel === 'notifications' ? undefined : preferences(userId).get()
    if (notifications !== source || history !== previous || settings !== flags) {
      settings = flags
      source = notifications
      previous = history
      // Connected chat is memory-only and never enters demo persistence.
      const local = notifications.filter(n => (n.kind === 'chat' && n.groupId ?
        n.senderId !== userId && n.participants?.includes(userId) : n.userId === userId) && (!remote || n.kind !== 'chat') &&
        (channel === 'all' || (channel === 'messages') === isMessage(n))).map(forViewer)
      const received = history?.length ?
        mergeNewest<Notice>(history.filter(n => n.userId === userId),local.sort(newestFirst)) : local
      const items = flags?.size ? received.filter(n => {
        const through = isMessage(n) && flags.get(threadPeer(n))?.cleared
        return !through || Date.parse(n.createdAt) > through
      }) : received
      const sent = channel === 'messages' ? notifications.filter((n): n is Message =>
        (!remote || n.kind !== 'chat') && isSentMessage(n,userId)) : []
      if (history && channel === 'messages') {
        for (const n of history) if (n.kind === 'chat' && n.senderId === userId) sent.push(n)
      }
      if (items.length !== feed.items.length || items.some((n, i) => n !== feed.items[i]) ||
          sent.length !== feed.sent.length || sent.some((n, i) => n !== feed.sent[i])) {
        feed = {items, unread: items.filter(n => !n.read), sent}
      }
      count = feed.unread.length
      if (flags?.size) {
        const actual = new Set(feed.unread.filter(isMessage).map(threadPeer))
        // A saved reminder can outlive membership in its conversation.
        let groups:Set<string> | undefined
        for (const [id,v] of flags) {
          if (!v.unread || actual.has(id)) continue
          if (id.startsWith('group:')) {
            groups ??= new Set((remote ?? notifications).flatMap(n =>
              n.kind === 'chat' && !n.left && n.groupId && n.participants?.includes(userId) ? [n.groupId] : []))
            if (!groups.has(id)) continue
          }
          count++
        }
      }
    }
    return feed
  }
  return {read, unreadCount: () => { read(); return count }}
}

// Resolve permissions at read time. A temporary reviewer may no longer have finance access.
export function destination(notice: Notice, state: State) {
  switch (notice.kind) {
    case 'review':
      if (can(state, notice.userId, 'review')) {
        return {label: 'Purchase approvals', icon: ClipboardCheck, path: 'approvals/' + notice.orderId}
      }
      return {label: 'Purchase orders', icon: Package, path: 'orders/' + notice.orderId}
    case 'order':
      return {label: 'Purchase orders', icon: Package, path: 'orders/' + notice.orderId}
    case 'financing':
      if (can(state, notice.userId, 'finance')) {
        return {label: 'Financing', icon: Landmark, path: 'finance/financing/' + notice.financingId}
      }
      return {label: 'Profile · Finance access required', icon: UserRound, path: null}
    case 'chat':
    case 'skills': {
      const sender = state.users.find(user => user.id === notice.senderId)
      return {label: sender?.name ?? 'Agent skills', sender, icon: notice.kind === 'chat' ? MessageCircle : Box, path: 'relay/' + encodeURIComponent(notice.id)}
    }
    case 'profile':
      return {label: 'Account profile', icon: UserRound, path: null}
  }
}

export function useNoticeActions({userId, navigate, openSettings}: Pick<InboxProps, 'userId' | 'navigate' | 'openSettings'>) {
  const [error, setError] = useState('')
  const mark = useCallback(async (ids: string[]) => {
    try {
      await markNotices(userId,ids)
      setError('')
    } catch(e) { setError(e instanceof Error ? e.message : 'Could not update notification.') }
  }, [userId])
  const open = useCallback((notice: Notice) => {
    const {path} = destination(notice, repository.getSnapshot())
    // Message read state follows the detail view, including direct links and browser history.
    if (!isMessage(notice) && !notice.read) void mark([notice.id])
    if (path) navigate(path)
    else openSettings('Profile')
  }, [mark, navigate, openSettings])
  return {mark, open, error}
}

const noticeTime = new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short'})

function NoticeTime({date}: {date: string}) {
  return <time dateTime={date}>{noticeTime.format(new Date(date))}</time>
}

const NoticeRow = memo(function NoticeRow({notice, label, icon: Icon, open}: {
  notice: Notice
  label: string
  icon: typeof Bell
  open: (notice: Notice) => void
}) {
  return <Card as="article" data-read={notice.read}>
    <button type="button" className="notice-copy ui-stretched-action" onClick={() => open(notice)}>
      <span className="notice-destination">
        <Icon size={16} aria-hidden="true"/><span className="icon-label">{label}</span>
        {!notice.read && <i role="img" aria-label="Unread" />}
      </span>
      <strong>{notice.message}</strong>
      <NoticeTime date={notice.createdAt}/>
    </button>
  </Card>
})

function useNoticeList(props: InboxProps) {
  const {items, unread} = useSyncExternalStore(repository.subscribe, props.feed.read)
  const unreadKey = useShortcut('unread')
  const sortKey = useShortcut('sort')
  const filterKey = useShortcut('filter')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [sort, setSort] = useState('newest')
  const [kind, setKind] = useState('all')
  const filtered = kind !== 'all'
  const {mark, open, error} = useNoticeActions(props)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [unreadOnly, sort, kind])
  const records = useMemo(() => (unreadOnly ? unread : items)
    .filter(n => !filtered || n.kind === kind)
    .sort((a, b) => sort === 'newest' ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt)),
    [items, unread, unreadOnly, kind, filtered, sort])
  const tools = <div className="inbox-tools" role="group" aria-label="Notification controls">
    <button type="button" className="icon-button" aria-label="Unread only" aria-keyshortcuts={unreadKey} data-tooltip="left"
      aria-pressed={unreadOnly} onClick={() => setUnreadOnly(value => !value)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 4H7a2 2 0 0 0-1.8 1.2L2 13v5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5l-.8-2M2 13h6l2 3h4l2-3h6"/>
        <circle cx="18" cy="5" r="3" fill="currentColor" stroke="none"/>
      </svg>
    </button>
    <IconButton icon={CheckCheck} label="Mark all as read" data-tooltip="left"
      disabled={!unread.length} onClick={() => void mark(unread.map(n => n.id))}/>
    <SelectControl icon={ListFilter} aria-label="Sort notifications"
      aria-keyshortcuts={sortKey} data-tooltip="left"
      value={sort} data-active={sort !== 'newest'} onChange={event => setSort(event.target.value)}>
      <option value="newest">Newest first</option>
      <option value="oldest">Oldest first</option>
    </SelectControl>
    <SelectControl icon={SlidersHorizontal} aria-label="Filter notifications" aria-keyshortcuts={filterKey} data-tooltip="left"
      value={kind} data-active={kind !== 'all'} onChange={event => setKind(event.target.value)}>
      <option value="all">All types</option>
      <option value="order">Purchase orders</option>
      <option value="review">Purchase approvals</option>
      <option value="financing">Financing</option>
      <option value="profile">Account</option>
    </SelectControl>
  </div>
  return {unread, records, tools, list, error, open, unreadOnly, filtered, reset() {
    setUnreadOnly(false)
    setKind('all')
  }}
}

// Keep file handling and the thread editor off the initial dashboard path.
const Messenger = lazy(() => import('./Messenger').then(
  module => ({default: module.Messenger}),
  () => ({default: () => <div role="alert" className="thread-empty">Couldn’t load Relay. Refresh and try again.</div>}),
))

export const Relay = memo(function Relay(props: InboxProps & {messageId: string; mobile: boolean; paneOpen:boolean; toolsHost:HTMLDivElement | null; openSkillNotice:(link:SkillNoticeLink)=>void}) {
  const {items, sent, unread} = useSyncExternalStore(subscribeRelay, props.feed.read)
  const {error, mark} = useNoticeActions(props)
  const status = useSyncExternalStore(subscribeRelay,connectionStatus)
  if (status) return <div role="status" className="thread-empty">{status}</div>
  return <Suspense fallback={<div role="status" className="thread-empty">Loading Relay…</div>}>
    <Messenger key={props.userId} unreadMessages={unread} paneOpen={props.paneOpen} toolsHost={props.toolsHost} state={props.state} userId={props.userId} received={items} sent={sent} route={props.messageId}
      openSkillNotice={props.openSkillNotice} navigate={props.navigate} mark={mark} error={error} mobile={props.mobile}/>
  </Suspense>
})

export const Inbox = memo(function Inbox(props: InboxProps) {
  const {panel, state} = props
  const {unread, records, tools, list, error, open, unreadOnly, filtered, reset} = useNoticeList(props)
  const Heading = panel ? 'h2' : 'h1'
  const title = <div className="inbox-title">
    <Heading><span>Notifications</span></Heading>
    {unread.length > 0 && <CountBadge className="inbox-count" role="status" aria-label="Unread notifications" value={unread.length}/>}
  </div>
  const content = <div className="shell-page inbox">
    {!panel && <header>
      {title}
      <p>Activity and updates for your account.</p>
    </header>}
    {!panel && <div className="inbox-controls">{tools}</div>}
    {error && <p role="alert">{error}</p>}
    <MotionList className="notice-list" animateInsertions>{records.map(notice =>
      <NoticeRow key={notice.id} notice={notice} {...destination(notice, state)} open={open}/>
    )}</MotionList>
    {!records.length && <Card as="div" className="blank">
      <Bell aria-hidden="true"/>
      <h2>{filtered ? 'No matching notifications' : unreadOnly ? 'All caught up' : 'No notifications yet'}</h2>
      {(unreadOnly || filtered) && <Button variant="outline" onClick={reset}>Show all notifications</Button>}
    </Card>}
  </div>

  if (!panel) return content
  return <>
    <header className="inbox-header">
      {title}
      {tools}
    </header>
    <div className="overlay-scroll" ref={list}>{content}</div>
  </>
})
