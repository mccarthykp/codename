import { useShortcut } from './KeyBindings'
import { MotionList } from './MotionList'
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Bell, CheckCheck, ClipboardCheck, Landmark, ListFilter, Package, SlidersHorizontal, UserRound } from 'lucide-react'
import { SelectControl } from './SelectControl'
import { can, repository, type Notice, type State } from '../core'

export interface InboxProps {
  userId: string
  navigate: (path: string) => void
  openProfile: () => void
  panel?: boolean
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
    case 'profile':
      return {label: 'Account profile', icon: UserRound, path: null}
  }
}

export function useNoticeActions({userId, navigate, openProfile}: Pick<InboxProps, 'userId' | 'navigate' | 'openProfile'>) {
  const [error, setError] = useState('')
  async function mark(ids: string[]) {
    try {
      for (const notificationId of ids) await repository.execute(userId, {type: 'read', notificationId})
      setError('')
    } catch(e) { setError(e instanceof Error ? e.message : 'Could not update notification.') }
  }
  function open(notice: Notice) {
    const {path} = destination(notice, repository.getSnapshot())
    if (!notice.read) void mark([notice.id])
    if (path) navigate(path)
    else openProfile()
  }
  return {mark, open, error}
}

export function Inbox({userId, navigate, openProfile, panel}: InboxProps) {
  const state = useSyncExternalStore(repository.subscribe, repository.getSnapshot)
  const unreadKey = useShortcut('unread')
  const sortKey = useShortcut('sort')
  const filterKey = useShortcut('filter')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [sort, setSort] = useState('newest')
  const [kind, setKind] = useState('all')
  const {mark, open, error} = useNoticeActions({userId, navigate, openProfile})
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [unreadOnly, sort, kind])
  const mine = state.notifications.filter(n => n.userId === userId)
  const unread = mine.filter(n => !n.read)
  const records = (unreadOnly ? unread : mine)
    .filter(n => kind === 'all' || n.kind === kind)
    .sort((a, b) => sort === 'newest' ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt))
  const tools = <div className="inbox-tools" role="group" aria-label="Notification controls">
    <button type="button" className="icon-button" aria-label="Unread only" aria-keyshortcuts={unreadKey} data-tooltip="left"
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
    <SelectControl icon={ListFilter} aria-label="Sort notifications" aria-keyshortcuts={sortKey} data-tooltip="left"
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
    <MotionList className="notice-list" animateInsertions>{records.map(notice => {
      const {label, icon: Icon} = destination(notice, state)
      return <article key={notice.id} data-read={notice.read}>
        <button type="button" className="notice-copy" onClick={() => open(notice)}>
          <span className="notice-destination">
            <Icon size={16} aria-hidden="true"/><span className="icon-label">{label}</span>
            {!notice.read && <i role="img" aria-label="Unread" />}
          </span>
          <strong>{notice.message}</strong>
          <time dateTime={notice.createdAt}>{new Date(notice.createdAt).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})}</time>
        </button>
      </article>
    })}</MotionList>
    {!records.length && <div className="blank">
      <Bell aria-hidden="true"/>
      <h2>{kind !== 'all' ? 'No matching notifications' : unreadOnly ? 'All caught up' : 'No notifications yet'}</h2>
      {(unreadOnly || kind !== 'all') && <button className="shell-button" onClick={() => {
        setUnreadOnly(false)
        setKind('all')
      }}>Show all notifications</button>}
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
}
