import { isComposingKey } from '../../design/keyboard'
import { ChevronDown, Plus, X } from 'lucide-react'
import { memo, useEffect, useMemo, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { elapsed, type AgentChat } from '../../core'
import { useMinuteClock } from '../../shell/useMinuteClock'
import { fold, fuzzySearch } from '../../core/search'
import { play, seconds } from '../../shell/motion'
import { followPopupAnchor } from '../../shell/popupAnchor'
import { OverlayPresence, useOverlayFade } from '../../shell/OverlayPresence'

// A null selection shows the draft. Keep saved tabs open when returning to it.
type Session = { ids: string[]; active: string | null }

export function useAgentTabs(userId: string, chats?: AgentChat[]) {
  const [sessions, setSessions] = useState(() => new Map<string, Session>())
  const session = sessions.get(userId)
  const saved = useMemo(() => new Map(chats?.map(chat => [chat.id, chat])), [chats])
  return useMemo(() => {
    const tabs = (session?.ids ?? []).flatMap(id => saved.get(id) ?? [])
    const ids = tabs.map(chat => chat.id)
    const current = session?.active == null ? undefined : saved.get(session.active)
    const active = current?.id ?? null

    function update(ids: string[], active: string | null) {
      setSessions(previous => new Map(previous).set(userId, {ids, active}))
    }

    function select(id: string | null) {
      update(id === null || ids.includes(id) ? ids : [...ids, id], id)
    }

    function close(id: string) {
      const remaining = ids.filter(tab => tab !== id)
      const neighbor = remaining[ids.indexOf(id)] ?? remaining.at(-1) ?? null
      update(remaining, active === id ? neighbor : active)
    }

    return {tabs, active, current, history:chats ?? [], select, close}
  }, [chats, saved, session, userId])
}

type Chats = ReturnType<typeof useAgentTabs>

// Leave room for the history menu even if a swipe or keyboard focus moved the
// strip since the active chat last changed. The draft lives outside the strip.
function revealChatTab(tab: HTMLElement) {
  const row = tab.closest<HTMLElement>('.chat-saved')
  if (!row || row.scrollWidth <= row.clientWidth) return
  const style = getComputedStyle(row)
  const historyWidth = parseFloat(style.getPropertyValue('--chat-history-min-width'))
  const edge = parseFloat(style.getPropertyValue('--menu-edge-space'))
  const bounds = row.getBoundingClientRect()
  const box = tab.getBoundingClientRect()
  const overflow = Math.max(box.right - bounds.right, box.left + historyWidth + edge - window.innerWidth)
  const shift = Math.min(box.left - bounds.left, Math.max(0, overflow))
  if (Math.abs(shift) >= .5) row.scrollLeft += shift
}

export const AgentToolbar = memo(function AgentToolbar({chats}: {chats: Chats}) {
  const {tabs, active} = chats
  const [open, setOpen] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)

  useLayoutEffect(() => {
    if (active === null) {
      if (strip.current) strip.current.scrollLeft = 0
      return
    }
    const tab = selected.current!.parentElement!
    const reveal = () => revealChatTab(tab)
    reveal()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(reveal) : null
    observer?.observe(strip.current!)
    observer?.observe(tab)
    return () => observer?.disconnect()
  }, [active, tabs.length])

  useLayoutEffect(() => {
    const caret = trigger.current!
    return play(caret, {opacity:['0','1'], transform:['translateY(-12%)', 'none']},
      seconds(caret, '--disclosure-duration-ms'), 'out')
  }, [active])

  useLayoutEffect(() => {
    if (restore.current) selected.current?.focus({preventScroll:true})
    restore.current = false
  })

  function select(id: string | null = null) {
    restore.current = true
    setOpen(false)
    chats.select(id)
  }

  function close(id: string) {
    setOpen(false)
    chats.close(id)
    restore.current = true
  }

  function keys(event: KeyboardEvent, id: string | null) {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    const order: (string | null)[] = tabs.map(tab => tab.id)
    if (active === null) order.unshift(null)
    const index = order.indexOf(id)
    switch (event.key) {
      case 'ArrowLeft': select(order[(index + order.length - 1) % order.length]); break
      case 'ArrowRight': select(order[(index + 1) % order.length]); break
      case 'ArrowDown':
        if (id !== active) chats.select(id)
        setOpen(true)
        break
      case 'Delete': if (id !== null) close(id); break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  function tab(id: string | null, title: string) {
    const current = active === id
    return <div key={id} className={id === null ? 'chat-tab chat-new' : 'chat-tab'} data-active={current}>
      <button className="chat-title" ref={current ? selected : undefined} type="button"
        aria-pressed={current} aria-controls="main-content"
        onKeyDown={event => keys(event, id)} onClick={() => current ? setOpen(!open) : select(id)}>
        <span>{title}</span>
      </button>
      {current && <button className="chat-history-trigger" ref={trigger} type="button" aria-label="Chat history"
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? 'chat-history' : undefined}
        onKeyDown={event => keys(event, id)} onClick={() => setOpen(!open)}>
        <ChevronDown size={14} aria-hidden="true"/>
      </button>}
      {!current && id !== null && <button type="button" className="chat-close" aria-label={'Close ' + title}
        onClick={() => close(id)}><X size={14} aria-hidden="true"/></button>}
    </div>
  }

  return <div className="chat-tabs" role="group" aria-label="Open chats">
    {active === null && tab(null, 'New chat')}
    {tabs.length > 0 && <div className="chat-saved" ref={strip}
      onWheel={event => {
        if (event.ctrlKey || event.deltaX || event.shiftKey) return
        const row = event.currentTarget
        if (row.scrollWidth > row.clientWidth) row.scrollLeft += event.deltaY
      }}>
      {tabs.map(({id, title}) => tab(id, title))}
    </div>}
    <OverlayPresence>
      {open && <HistoryMenu chats={chats} trigger={trigger} select={select} dismiss={() => setOpen(false)}/>}
    </OverlayPresence>
  </div>
})

function lastActivity(chat: AgentChat) {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const stamp = Date.parse(chat.messages[i].sentAt ?? '')
    if (Number.isFinite(stamp)) return stamp
  }
  return 0 // Older demo conversations have no timestamps.
}

const HistoryRow = memo(function HistoryRow({chat, time, now, activity, status, select}: {
  chat: AgentChat
  time: number
  now: number
  activity: string
  status: 'Current' | 'Toolbar' | ''
  select: (id: string) => void
}) {
  return <button type="button" role="menuitemradio" aria-checked={status === 'Current'}
    aria-label={chat.title} aria-description={status ? status + ', ' + activity : activity}
    tabIndex={-1} onClick={() => select(chat.id)}>
    <span className="history-title">{chat.title}</span>
    {status && <small>{status}</small>}
    {time ? <time dateTime={new Date(time).toISOString()}>{elapsed(time, now)}</time>
      : <small>—</small>}
  </button>
})

function HistoryMenu({chats, trigger, select, dismiss}: {
  chats: Chats
  trigger: RefObject<HTMLButtonElement>
  select: (id?: string) => void
  dismiss: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const query = fold(search)
  const searching = !!query
  const hasHistory = chats.history.length > 0
  const now = useMinuteClock(hasHistory)
  const openIds = useMemo(() => new Set(chats.tabs.map(chat => chat.id)), [chats.tabs])
  const history = useMemo(() => {
    if (!chats.history.length) return []
    const format = new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short'})
    return chats.history.map(chat => {
      const time = lastActivity(chat)
      return {chat, time, activity:time ? 'Last active ' + format.format(time) : 'Last activity unknown'}
    }).sort((a, b) => b.time - a.time)
  }, [chats.history])
  // Index message bodies only while searching, without re-sorting or formatting dates.
  const index = useMemo(() => searching ? history.map(row => ({
    ...row, terms:[fold(row.chat.title), ...row.chat.messages.map(message => fold(message.text))],
  })) : [], [history, searching])
  const matches = useMemo(() => query ? fuzzySearch(index, query) : history, [history, index, query])
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const today = matches.filter(row => row.time >= midnight)
  const previous = matches.filter(row => row.time < midnight)
  const visible = useOverlayFade(menu)

  useLayoutEffect(() => {
    if (visible) results.current!.scrollTop = 0
  }, [query, visible])

  useLayoutEffect(() => {
    if (!visible) return
    const panel = menu.current!
    setSearch('')
    const focusTarget = searchField.current ?? results.current!
    focusTarget.focus({preventScroll:true})
    const anchor = trigger.current!.parentElement!
    revealChatTab(anchor)
    const minimum = parseFloat(getComputedStyle(panel).getPropertyValue('--chat-history-min-width'))
    return followPopupAnchor(panel, anchor, (box, {left, top, width, height, gap}) => {
      if (!anchor.isConnected || panel.inert) return
      // Keep the tab and menu flush until a narrower list would crowd the titles.
      const size = Math.min(320, width, Math.max(minimum, left + width - box.left))
      const y = Math.max(top, box.bottom + gap)
      panel.style.width = size + 'px'
      panel.style.left = Math.max(left, Math.min(box.left, left + width - size)) + 'px'
      panel.style.top = y + 'px'
      panel.style.setProperty('--menu-room', top + height - y + 'px')
    })
  }, [trigger, visible, hasHistory])

  useEffect(() => {
    if (!visible) return
    function outside(event: Event) {
      const target = event.target as Node
      if (target instanceof Element && target.closest('.notification-card') && !target.closest('.notification-action')) return
      if (!menu.current?.contains(target) && !trigger.current?.parentElement?.contains(target)) dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [trigger, dismiss, visible])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (isComposingKey(event.nativeEvent)) return
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault()
      event.stopPropagation()
      dismiss()
      trigger.current?.focus({preventScroll:true})
      return
    }
    if (!hasHistory) return
    const field = event.target instanceof HTMLInputElement
    if (field && event.key === 'Enter') {
      event.preventDefault()
      const first = today[0] ?? previous[0]
      if (query && first) select(first.chat.id)
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    if (field && (event.key === 'Home' || event.key === 'End')) return
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input, button'))
    const index = items.indexOf(event.target as HTMLElement)
    const last = items.length - 1
    let next: number
    switch (event.key) {
      case 'Home': next = 1; break
      case 'End': next = last; break
      case 'ArrowDown': next = (index + 1) % items.length; break
      case 'ArrowUp': next = (index + last) % items.length; break
      default: return
    }
    event.preventDefault()
    items[next]?.focus()
  }

  function group(name: string, rows: typeof matches) {
    if (!rows.length) return null
    return <div className="history-group" role="group" aria-label={name}>
      <div className="history-heading" aria-hidden="true">{name}</div>
      {rows.map(({chat, time, activity}) => <HistoryRow key={chat.id} chat={chat}
        time={time} now={now} activity={activity} select={select}
        status={chat.id === chats.active ? 'Current' : openIds.has(chat.id) ? 'Toolbar' : ''}/>)}
    </div>
  }

  return createPortal(<div className="chat-history search-menu" ref={menu} onKeyDown={navigate}>
    {hasHistory && <input ref={searchField} type="search" placeholder="Chat history" aria-label="Chat history"
      aria-controls="chat-history" autoComplete="off" spellCheck={false} value={search}
      onChange={event => setSearch(event.target.value)}/>}
    <div ref={results} tabIndex={-1} role="menu" aria-label="Chat history" id="chat-history" className="overlay-scroll">
      {chats.current && <div className="history-new">
        <button role="menuitem" tabIndex={-1} type="button" onClick={() => select()}>
          <Plus size={16} aria-hidden="true"/>New chat
        </button>
      </div>}
      {group('Today', today)}
      {group('Previous', previous)}
      {!matches.length && <p role="status">{query ? 'No matching chats' : 'No chat history'}</p>}
    </div>
  </div>, document.body)
}
