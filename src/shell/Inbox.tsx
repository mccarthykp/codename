import { MotionList } from './MotionList'
import { useLayoutEffect, useRef, useState } from 'react'
import { Bell, ChevronRight, ClipboardCheck, Landmark, ListFilter, Package, SlidersHorizontal, UserRound } from 'lucide-react'
import { SelectControl } from './SelectControl'
import { can, repository, type Notice, type State } from '../core'

interface InboxProps {
  state: State
  userId: string
  navigate: (path: string) => void
  openProfile: () => void
  panel?: boolean
}

// Resolve permissions at read time. A temporary reviewer may no longer have finance access.
function destination(notice: Notice, state: State) {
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

export function Inbox({state, userId, navigate, openProfile, panel}: InboxProps) {
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [sort, setSort] = useState('newest')
  const [kind, setKind] = useState('all')
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [unreadOnly, sort, kind])
  const mine = state.notifications.filter(n => n.userId === userId)
  const unread = mine.filter(n => !n.read)
  const records = (unreadOnly ? unread : mine)
    .filter(n => kind === 'all' || n.kind === kind)
    .sort((a, b) => sort === 'newest' ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt))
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

  const tools = <div className="inbox-tools" role="group" aria-label="Notification controls">
    <button type="button" className="icon-button" aria-label="Unread only" data-tooltip="left"
      aria-pressed={unreadOnly} onClick={() => setUnreadOnly(value => !value)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 4H7a2 2 0 0 0-1.8 1.2L2 13v5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5l-.8-2M2 13h6l2 3h4l2-3h6"/>
        <circle cx="18" cy="5" r="3" fill="currentColor" stroke="none"/>
      </svg>
    </button>
    <SelectControl icon={ListFilter} aria-label="Sort notifications" data-tooltip="left"
      value={sort} data-active={sort !== 'newest'} onChange={event => setSort(event.target.value)}>
      <option value="newest">Newest first</option>
      <option value="oldest">Oldest first</option>
    </SelectControl>
    <SelectControl icon={SlidersHorizontal} aria-label="Filter notifications" data-tooltip="left"
      value={kind} data-active={kind !== 'all'} onChange={event => setKind(event.target.value)}>
      <option value="all">All types</option>
      <option value="order">Purchase orders</option>
      <option value="review">Purchase approvals</option>
      <option value="financing">Financing</option>
      <option value="profile">Account</option>
    </SelectControl>
  </div>
  const content = <div className="shell-page inbox">
    {!panel && <header><h1>Notifications</h1><p>Activity and updates for your account.</p></header>}
    {(!panel || unread.length > 0) && <div className="inbox-controls">
      {unread.length > 0 && <button className="shell-button with-check" onClick={() => void mark(unread.map(n => n.id))}>
        <span className="icon-label">Mark all as read</span><span className="checkmark" aria-hidden="true" />
      </button>}
      {!panel && tools}
    </div>}
    {error && <p role="alert">{error}</p>}
    <MotionList className="notice-list">{records.map(notice => {
      const {label, icon: Icon} = destination(notice, state)
      return <article key={notice.id}>
        <button className="notice-open" onClick={() => open(notice)}>
          <span className="notice-destination">
            <Icon size={16} aria-hidden="true"/><span className="icon-label">{label}</span>
            {!notice.read && <i aria-label="Unread" />}<ChevronRight size={15} aria-hidden="true"/>
          </span>
          <strong>{notice.message}</strong>
        </button>
        <footer>
          <time dateTime={notice.createdAt}>{new Date(notice.createdAt).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})}</time>
          {notice.read ? <span>Read</span> :
            <button className="quiet-action" onClick={() => void mark([notice.id])}>Mark read</button>}
        </footer>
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
      <h2>Notifications</h2>
      {unread.length > 0 && <span aria-label={unread.length + ' unread'}>{unread.length}</span>}
      {tools}
    </header>
    <div className="overlay-scroll" ref={list}>{content}</div>
  </>
}
