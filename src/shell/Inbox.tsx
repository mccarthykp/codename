import { createPortal } from 'react-dom'
import { MessageFilter } from './MessageFilter'
import { useShortcut } from './KeyBindings'
import { MotionList } from './MotionList'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Bell, Box, CheckCheck, ClipboardCheck, Inbox as InboxIcon, Landmark, ListFilter, Package, SlidersHorizontal, UserRound } from 'lucide-react'
import { SelectControl } from './SelectControl'
import { UserAvatar } from './UserAvatar'
import { can, repository, type Notice, type State } from '../core'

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
  let source: Notice[] | undefined
  let feed: {items: Notice[]; unread: Notice[]} = {items: [], unread: []}
  function read() {
    const {notifications} = repository.getSnapshot()
    if (notifications !== source) {
      source = notifications
      const items = notifications.filter(n => n.userId === userId &&
        (channel === 'all' || (channel === 'messages' ? n.kind === 'skills' : n.kind !== 'skills')))
      if (items.length !== feed.items.length || items.some((n, i) => n !== feed.items[i])) {
        feed = {items, unread: items.filter(n => !n.read)}
      }
    }
    return feed
  }
  return {read, unreadCount: () => read().unread.length}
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
    case 'skills': {
      const sender = state.users.find(user => user.id === notice.senderId)
      return {label: sender?.name ?? 'Agent skills', sender, icon: Box, path: 'messages/' + encodeURIComponent(notice.id)}
    }
    case 'profile':
      return {label: 'Account profile', icon: UserRound, path: null}
  }
}

export function useNoticeActions({userId, navigate, openSettings}: Pick<InboxProps, 'userId' | 'navigate' | 'openSettings'>) {
  const [error, setError] = useState('')
  const mark = useCallback(async (ids: string[]) => {
    try {
      await repository.execute(userId, {type:'readMany', notificationIds:ids})
      setError('')
    } catch(e) { setError(e instanceof Error ? e.message : 'Could not update notification.') }
  }, [userId])
  const open = useCallback((notice: Notice) => {
    const {path} = destination(notice, repository.getSnapshot())
    // Message read state follows the detail view, including direct links and browser history.
    if (notice.kind !== 'skills' && !notice.read) void mark([notice.id])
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
  return <article data-read={notice.read}>
    <button type="button" className="notice-copy" onClick={() => open(notice)}>
      <span className="notice-destination">
        <Icon size={16} aria-hidden="true"/><span className="icon-label">{label}</span>
        {!notice.read && <i role="img" aria-label="Unread" />}
      </span>
      <strong>{notice.message}</strong>
      <NoticeTime date={notice.createdAt}/>
    </button>
  </article>
})

function MessageDetail({notice, state}: {notice: Notice; state: State}) {
  const {sender, label} = destination(notice, state)
  return <article className="message-detail" aria-labelledby="message-sender">
    <header>
      {sender ? <UserAvatar user={sender}/> : <Box aria-hidden="true" size={20}/>}
      <div>
        <h1 id="message-sender">{label}</h1>
        <NoticeTime date={notice.createdAt}/>
      </div>
    </header>
    <p>{notice.message}</p>
  </article>
}

const allSenders: ReadonlySet<string> = new Set()

function useNoticeList(props: InboxProps, messages: boolean) {
  const {items, unread} = useSyncExternalStore(repository.subscribe, props.feed.read)
  const unreadKey = useShortcut('unread')
  const sortKey = useShortcut('sort')
  const filterKey = useShortcut('filter')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [sort, setSort] = useState('newest')
  const [kind, setKind] = useState('all')
  const [senders, setSenders] = useState(allSenders)
  const filtered = messages ? senders.size > 0 : kind !== 'all'
  const {mark, open, error} = useNoticeActions(props)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [unreadOnly, sort, kind, senders])
  const records = useMemo(() => (unreadOnly ? unread : items)
    .filter(n => !filtered || (messages ? n.kind === 'skills' && n.senderId && senders.has(n.senderId) : n.kind === kind))
    .sort((a, b) => sort === 'newest' ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt)),
    [items, unread, unreadOnly, kind, messages, senders, filtered, sort])
  const tools = <div className="inbox-tools" role="group" aria-label={messages ? 'Message controls' : 'Notification controls'}>
    <button type="button" className="icon-button" aria-label="Unread only" aria-keyshortcuts={messages ? undefined : unreadKey} data-tooltip="left"
      aria-pressed={unreadOnly} onClick={() => setUnreadOnly(value => !value)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 4H7a2 2 0 0 0-1.8 1.2L2 13v5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5l-.8-2M2 13h6l2 3h4l2-3h6"/>
        <circle cx="18" cy="5" r="3" fill="currentColor" stroke="none"/>
      </svg>
    </button>
    <button type="button" className="icon-button" aria-label="Mark all as read" data-tooltip="left"
      disabled={!unread.length} onClick={() => void mark(unread.map(n => n.id))}>
      <CheckCheck aria-hidden="true"/>
    </button>
    <SelectControl icon={ListFilter} aria-label={messages ? 'Sort messages' : 'Sort notifications'}
      aria-keyshortcuts={messages ? undefined : sortKey} data-tooltip="left"
      value={sort} data-active={sort !== 'newest'} onChange={event => setSort(event.target.value)}>
      <option value="newest">Newest first</option>
      <option value="oldest">Oldest first</option>
    </SelectControl>
    {messages ? <MessageFilter state={props.state} value={senders} onChange={setSenders}/> :
      <SelectControl icon={SlidersHorizontal} aria-label="Filter notifications" aria-keyshortcuts={filterKey} data-tooltip="left"
        value={kind} data-active={kind !== 'all'} onChange={event => setKind(event.target.value)}>
        <option value="all">All types</option>
        <option value="order">Purchase orders</option>
        <option value="review">Purchase approvals</option>
        <option value="financing">Financing</option>
        <option value="profile">Account</option>
      </SelectControl>}
  </div>
  return {items, unread, records, tools, list, error, open, mark, unreadOnly, filtered, reset() {
    setUnreadOnly(false)
    setKind('all')
    setSenders(allSenders)
  }}
}

export const Messages = memo(function Messages(props: InboxProps & {messageId: string; toolbar: HTMLDivElement | null}) {
  const {items, records, tools, error, open, mark, unreadOnly, filtered, reset} = useNoticeList(props, true)
  // Resolve the route inside this profile's message feed, never the full notification store.
  const selected = props.messageId ? items.find(item => encodeURIComponent(item.id) === props.messageId) : undefined
  const unreadId = selected && !selected.read ? selected.id : undefined
  const opening = useRef<string>()
  useEffect(() => {
    if (unreadId && opening.current !== unreadId) void mark([unreadId])
    opening.current = unreadId
  }, [mark, unreadId])

  if (props.messageId) return <section className="shell-page messages" aria-label="Messages">
    <button type="button" className="message-back" onClick={() => props.navigate('messages')}>
      <ArrowLeft size={16} aria-hidden="true"/><span className="icon-label">Back to Messages</span>
    </button>
    {error && <p role="alert">{error}</p>}
    {selected ? <MessageDetail notice={selected} state={props.state}/> :
      <div className="blank"><h1>Message unavailable</h1></div>}
  </section>
  return <section className="shell-page messages" aria-labelledby="messages-title">
    <header>
      <h1 id="messages-title">Messages</h1>
      {props.toolbar ? createPortal(tools, props.toolbar) : tools}
    </header>
    {error && <p role="alert">{error}</p>}
    <MotionList className="notice-list" animateInsertions>{records.map(notice =>
      <NoticeRow key={notice.id} notice={notice} {...destination(notice, props.state)} open={open}/>
    )}</MotionList>
    {!records.length && <div className="blank">
      <InboxIcon aria-hidden="true"/>
      <h2>{filtered ? 'No matching messages' : unreadOnly ? 'All caught up' : 'No messages yet'}</h2>
      {(unreadOnly || filtered) && <button className="shell-button" onClick={reset}>Show all messages</button>}
    </div>}
  </section>
})

export const Inbox = memo(function Inbox(props: InboxProps) {
  const {panel, state} = props
  const {unread, records, tools, list, error, open, unreadOnly, filtered, reset} = useNoticeList(props, false)
  const Heading = panel ? 'h2' : 'h1'
  const title = <div className="inbox-title">
    <Heading><span>Notifications</span></Heading>
    {unread.length > 0 && <span className="inbox-count" role="status" aria-label="Unread notifications">
      <span>{unread.length}</span>
    </span>}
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
    {!records.length && <div className="blank">
      <Bell aria-hidden="true"/>
      <h2>{filtered ? 'No matching notifications' : unreadOnly ? 'All caught up' : 'No notifications yet'}</h2>
      {(unreadOnly || filtered) && <button className="shell-button" onClick={reset}>Show all notifications</button>}
    </div>}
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
