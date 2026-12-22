import { createPortal } from 'react-dom'
import { IconButton } from '../design/controls'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, BellOff, Box, CheckCheck, Inbox, Pin, Plus, SquarePen, Users } from 'lucide-react'
import { RecipientField, type Person } from './RecipientField'
import { conversations, isMessage, relayChatClock, relayClock, relayListClock, type Conversation, type Message, type Notice, type State, type User, workspaceUsers } from '../core'
import { fold } from '../core/search'
import { RelayComposer } from './RelayComposer'
import { relayDrafts, type RelayDraftEditor } from './relayDrafts'
import { MessageStack, mobileChat } from './MessageStack'
import { RelayMessage, type MessageAction } from './RelayMessage'
import { useConversationScroll } from './useConversationScroll'
import { conversationPositions, type ConversationPositions, type Selection } from './relayReading'
import { Disclosure, OverlayPresence } from './OverlayPresence'
import { ActionsMenu } from './ActionsMenu'
import { addChatMember, changeThread, preferences, subscribeRelay } from './relayClient'
import { ConversationRow } from './ConversationRow'
import type { ThreadAction } from './threadSettings'
import { useThreadSearch } from './ThreadSearch'
import { useEmojiPreference } from './relayPreferences'
import { useChatViewport } from './useChatViewport'
import { compareNames } from './compareNames'
import { UserAvatar } from './UserAvatar'
import { useMinuteClock } from './useMinuteClock'

interface Props {
  state: State
  userId: string
  received: Notice[]
  sent: Message[]
  route: string
  navigate: (path:string) => void
  mark: (ids:string[]) => Promise<void>
  error: string
  mobile: boolean
  unreadMessages:Notice[]
  paneOpen:boolean
  toolsHost:HTMLDivElement | null
}

const timestamp = new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short'})
const name = (row: Conversation) => row.groupName ?? row.contact?.name ?? 'Agent skills'
const last = (row: Conversation) => row.messages.at(-1)
const ownEntry = (entry: Message, userId: string) => entry.userId !== userId
const contactPath = (id: string) => 'with/' + encodeURIComponent(id)
const identity = (row: Conversation) => row.participants ? <Users size={20} aria-hidden="true"/> : row.contact ? <UserAvatar user={row.contact}/> : <Box size={20} aria-hidden="true"/>

const DraftPreview = memo(function DraftPreview({editor, fallback}: {
  editor: RelayDraftEditor
  fallback?: string
}) {
  const text = useSyncExternalStore(editor.observe, editor.preview)
  return text ? <><span className="draft-label">Draft</span> {text}</> : fallback
})

export function Messenger({state, userId, received, sent, route, navigate, mark, error, mobile, unreadMessages, paneOpen, toolsHost}: Props) {
  const [autoConvert] = useEmojiPreference(userId)
  const settings = useSyncExternalStore(subscribeRelay,preferences(userId).get)
  const {users, grants} = state
  const groups = useMemo(() => {
    const result = conversations({users, grants}, userId, received, sent)
    for (const [id,flags] of settings) {
      const row = result.get(id)
      const through = flags.cleared
      if (!row || !through) continue
      row.messages = row.messages.filter(entry => Date.parse(entry.createdAt) > through)
    }
    return result
  }, [users, grants, userId, received, sent, settings])
  // Keep an existing empty contact in its original slot through its first
  // outgoing messages. Re-rank on the next visit, or on an incoming message.
  const [emptyChats] = useState(() => new Set([...groups.values()].filter(row => !row.messages.length).map(row => row.id)))
  const members = useMemo(() => new Map(state.users.map(user => [user.id, user])), [state.users])
  const directory = useMemo<Person[]>(() => workspaceUsers({users, grants}).map(user => ({
    ...user, terms:[fold(user.name), fold(user.email ?? '')],
  })).sort(compareNames), [users, grants])

  const rows = useMemo(() => {
    const rank = (row:Conversation) => {
      if (emptyChats.has(row.id) && row.messages.every(entry => ownEntry(entry,userId))) return
      return last(row)
    }
    return Array.from(groups.values()).filter(row => !settings.get(row.id)?.cleared || row.messages.length).sort((a, b) => {
      const pinned = Number(!!settings.get(b.id)?.pinned) - Number(!!settings.get(a.id)?.pinned)
      if (pinned) return pinned
      const x = rank(a), y = rank(b)
      if (x && y) return Date.parse(y.createdAt) - Date.parse(x.createdAt)
      return x ? -1 : y ? 1 : compareNames({name:name(a)}, {name:name(b)})
    })
  }, [groups, userId, settings, emptyChats])

  const selected = useMemo(() => route && !route.startsWith('with/') ?
    received.find(n => encodeURIComponent(n.id) === route) : undefined, [route, received])
  const current = useMemo(() => {
    if (selected && isMessage(selected)) return groups.get(selected.kind === 'chat' && selected.groupId || selected.senderId || '')
    if (route.startsWith('with/')) {
      try { return groups.get(decodeURIComponent(route.slice(5))) } catch { return undefined }
    }
    return undefined
  }, [route, selected, groups])
  // The command acknowledgement and the first socket batch can arrive in
  // either order. Keep the new route in a loading state until it has history.
  const [joining,setJoining] = useState<string>()
  const openGroup = useCallback((id:string) => {
    const path = contactPath(id)
    setJoining(path)
    navigate('relay/' + path)
  }, [navigate])
  useEffect(() => { if (current?.participants && joining === route) setJoining(undefined) }, [current,joining,route])
  const [chatQuery, setChatQuery] = useState('')
  const collapse = paneOpen && !!route
  const [marking, setMarking] = useState(false)
  const [listError,setListError] = useState('')
  const reminders = Array.from(settings.values()).some(flags => flags.unread)
  async function readAll() {
    setMarking(true)
    setListError('')
    try {
      if (unreadMessages.length) await mark(unreadMessages.map(message => message.id))
      if (reminders) await changeThread(userId,{peer:'',action:'readAll'})
    } catch { setListError('Could not mark all conversations as read.') }
    finally { setMarking(false) }
  }
  const positions = useMemo(() => conversationPositions(userId), [userId])
  const drafts = useMemo(() => relayDrafts(userId), [userId])
  useEffect(() => drafts.watch(), [drafts])
  async function update(row:Conversation,action:ThreadAction) {
    const peer = row.id
    if (action === 'read' && row.unread.length) await mark(row.unread)
    if (action === 'read' && !settings.get(peer)?.unread) return
    const latest = last(row)
    await changeThread(userId,{peer,action,through:action === 'delete' ? (latest ? Date.parse(latest.createdAt) : Date.now()) : undefined})
    if (action === 'delete') {
      drafts.get(peer).clear()
      if (viewed.current === peer) navigate('relay')
    }
  }
  // Marking an already open chat unread is a reminder for the next visit.
  const viewed = useRef<string>()
  useEffect(() => {
    if (current && viewed.current !== current.id && settings.get(current.id)?.unread) {
      void changeThread(userId,{peer:current.id,action:'read'}).catch(() => setListError('Could not clear the unread marker.'))
    }
    viewed.current = current?.id
  }, [current, settings, userId])
  const messenger = useRef<HTMLElement>(null)
  useChatViewport(route ? messenger : null, mobile)
  const hasMessages = received.length + sent.length > 0
  const now = useMinuteClock(hasMessages)
  const listTime = useMemo(() => relayListClock(now), [now])
  const listDetail = useMemo(() => relayChatClock(now), [now])
  const opening = useRef<string>()
  const unread = current?.unread
  useEffect(() => {
    const batch = unread?.length ? JSON.stringify(unread) : undefined
    if (unread && batch && opening.current !== batch) void mark(unread)
    opening.current = batch
  }, [mark, unread])

  const back = useMemo(() => <IconButton icon={ArrowLeft} className="thread-back" label="Back to Relay"
    onClick={() => navigate('relay')}/>, [navigate])
  return <section ref={messenger} className="messages messenger" aria-label="Relay" data-detail={!!route} data-collapsed={collapse}>
    {(!mobile || route) && <h1 className="sr-only">Relay</h1>}
    {toolsHost && createPortal(<>
      <IconButton icon={CheckCheck} label="Mark all as read" data-tooltip="left"
        disabled={marking || !unreadMessages.length && !reminders} onClick={readAll}/>
      <IconButton icon={SquarePen} label="New" data-tooltip="left" onClick={() => {
        setChatQuery('')
        navigate('relay/compose')
      }}/>
    </>, toolsHost)}
    <aside aria-label="Conversations" ref={node => node?.toggleAttribute('inert', mobile ? !!route : collapse)}>
      <div className="contact-list overlay-scroll">
        {rows.map(row => {
          const latest = last(row)
          const date = latest && new Date(latest.createdAt)
          const sentAt = date && timestamp.format(date)
          const detail = date && listDetail(date.getTime())
          const preview = latest && (ownEntry(latest, userId) ? 'You: ' : '') + latest.message
          const flags = settings.get(row.id)
          const count = row.unread.length || Number(!!flags?.unread)
          return <ConversationRow key={row.id} name={name(row)} mobile={mobile} current={current === row}
              flags={flags} unread={count} change={action => update(row,action)}
              open={() => {
                if (current === row && flags?.unread) void update(row,'read').catch(() => setListError('Could not clear the unread marker.'))
                const saved = positions.get(row)
                const resume = saved.selection || saved.main?.end === false
                if (resume && current === row) return
                const to = !resume && latest?.userId === userId
                  ? encodeURIComponent(latest.id) : contactPath(row.id)
                navigate('relay/' + to)
              }}>
              {identity(row)}
              <span className="contact-copy">
                <span><strong>{name(row)}</strong>
                  {!!count && <span className="unread-total" aria-label={count + ' unread'}>[{count}]</span>}
                  {latest && date && detail && <time dateTime={latest.createdAt} data-tooltip="above" data-tooltip-label={sentAt} aria-description={sentAt}>
                    <span className="contact-when">{listTime(date)}</span>
                    <span className="contact-detail" aria-hidden="true" data-clock={detail.clock}>
                      <span className="chat-date" data-date={detail.date}/>
                    </span>
                  </time>}
                </span>
                <span>
                  {flags?.pinned && <Pin size={12} aria-label="Pinned"/>}
                  {flags?.muted && <BellOff size={12} aria-label="Muted"/>}
                  <span className="contact-snippet">
                    {row.active ? <DraftPreview editor={drafts.get(row.id)} fallback={preview}/> : preview}
                  </span>
                </span>
              </span>
          </ConversationRow>
        })}
        {!rows.length && <div className="thread-empty">No other workspace members</div>}
        {(listError || error) && <div role="alert">{listError || error}</div>}
      </div>
    </aside>
    {current ? <Thread openGroup={openGroup} key={current.id}
        now={now} members={members} mobile={mobile} directory={directory} autoConvert={autoConvert}
        messageId={selected?.id}
        positions={positions} row={current} userId={userId} back={back} drafts={drafts}/> :
      route === 'compose' ? <section className="thread new-message">
        <header className="thread-header">{back}<h2>New chat</h2></header>
        <div className="chat-recipient">
          <RecipientField options={directory.filter(person => person.id !== userId)}
            query={chatQuery} search={setChatQuery} choose={id => navigate('relay/' + contactPath(id))}/>
        </div>
      </section> :
      route === joining ? <div className="thread-empty"><span role="status">Opening conversation…</span>{back}</div> :
      route && <div className="thread-empty">
        <Inbox size={32} aria-hidden="true"/><h2>Message unavailable</h2>{back}
      </div>}
  </section>
}

function AddMember({row,userId,directory,openGroup}: {
  row:Conversation; userId:string; directory:Person[]; openGroup:(id:string) => void
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open,setOpen] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const choices = directory.filter(({id}) => id !== userId && id !== row.id && !row.participants?.includes(id))
  async function add(id:string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const groupId = await addChatMember(userId,row.id,id)
      if (anchor.current) {
        setOpen(false)
        anchor.current.focus({preventScroll:true})
        openGroup(groupId)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this member.')
    } finally { setBusy(false) }
  }
  return <>
    <IconButton ref={anchor} icon={Plus} label="Add member" data-tooltip="left" aria-haspopup="menu" aria-expanded={open}
      disabled={!choices.length} aria-description={!choices.length ? 'All workspace members are already in this chat.' : undefined}
      onClick={() => { setError(''); setOpen(!open) }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true) }
      }}/>
    <OverlayPresence>
      {open && <ActionsMenu anchor={anchor.current!} label="Add workspace member" close={setOpen}>
        <p className="chat-sharing-note">Shares chat history and attachments.</p>
        {choices.map(person => <button type="button" role="menuitem" key={person.id} tabIndex={-1}
          aria-disabled={busy} onClick={() => void add(person.id)}>{person.name}</button>)}
        {error && <p role="alert" className="chat-sharing-note">{error}</p>}
      </ActionsMenu>}
    </OverlayPresence>
  </>
}

type Chat = Extract<Message, {kind:'chat'}>

const Thread = memo(function Thread({openGroup, row, positions, userId, drafts, back, messageId, directory, autoConvert, mobile, members, now}: {
  openGroup:(id:string) => void
  directory:Person[]
  members:ReadonlyMap<string,User>
  now:number
  mobile:boolean
  autoConvert:boolean
  positions: ConversationPositions
  messageId?: string; row: Conversation; userId: string; drafts: ReturnType<typeof relayDrafts>; back: ReactNode
}) {
  const linked = messageId ? row.messages.find(entry => entry.id === messageId) : undefined
  const parent = linked && linked.kind === 'chat' ? linked.replyTo : undefined
  const entries = row.messages
  const reading = positions.get(row)
  // A deep link targets a specific message on arrival. Reloading that same
  // history entry should resume wherever the reader subsequently scrolled.
  const [resumeLink] = useState(() => messageId && (reading.main || reading.branch) &&
    history.state?.relayUser === userId && history.state?.relayMessage === messageId ? messageId : undefined)
  const [selection, setSelection] = useState<Selection | undefined>(() => messageId && !resumeLink ?
    (parent ? {parent, active:messageId, expanded:true} : undefined) : reading.selection)
  const previousSelection = useRef(selection)
  const previousLink = useRef(messageId)
  const focusComposer = useRef(false)
  const thread = useRef<HTMLElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const search = useThreadSearch(entries, log, reading)
  const closeSearch = search.close
  const {roots, replies} = useMemo(() => {
    const roots: Message[] = []
    const replies = new Map<string, Chat[]>()
    const ids = new Set(entries.map(item => item.id))
    for (const item of entries) {
      if (item.kind === 'chat' && item.replyTo && ids.has(item.replyTo)) {
        const branch = replies.get(item.replyTo) ?? []
        branch.push(item)
        replies.set(item.replyTo, branch)
      } else roots.push(item)
    }
    return {roots, replies}
  }, [entries])
  const times = useMemo(() => {
    const format = relayClock(now)
    const chat = relayChatClock(now)
    const labels = new Map<string,{time:string; day:string; clock:string; date:string}>()
    for (const {createdAt} of entries) {
      if (!labels.has(createdAt)) {
        const time = Date.parse(createdAt)
        labels.set(createdAt, {time:format(time), day:format(time,true), ...chat(time)})
      }
    }
    return labels
  }, [now, entries])
  const openThread = search.open ? search.branch : selection?.expanded ? selection.parent : undefined
  const mobileThread = !search.open && mobile && openThread && replies.has(openThread) ? openThread : undefined
  const reply = selection && row.messages.find(entry => entry.id === selection.active)
  const firstReply = openThread ? replies.get(openThread)?.[0].id : undefined
  const previousFirstReply = useRef(firstReply)
  const expand = useCallback((parent:string, active:string) => setSelection({parent,active,expanded:true}), [])
  const {jump,jumpToLatest,onScroll} = useConversationScroll({
    log,row,positions,reading,resumeLink,selection,mobileThread,messageId,userId,searching:search.open,
    expand,
  })

  // A reply can start a new day inside a still-pinned conversation day.
  // Give the nested dates the space until the parent conversation resumes.
  useLayoutEffect(() => {
    if (!openThread) return
    const node = log.current!
    const branch = node.querySelector('.thread-item[data-open=true] .inline-replies')
    const firstDay = branch?.querySelector('.thread-day')?.parentElement
    const outer = branch?.closest('.thread-day-group')?.querySelector<HTMLElement>(':scope > .thread-day')
    if (!branch || !firstDay || !outer) return
    const update = () => {
      const bounds = outer.getBoundingClientRect()
      const covered = firstDay.getBoundingClientRect().top < bounds.bottom && branch.getBoundingClientRect().bottom > bounds.top
      outer.style.visibility = covered ? 'hidden' : ''
    }
    const observer = new ResizeObserver(update)
    observer.observe(node)
    observer.observe(node.querySelector('.thread-history')!)
    node.addEventListener('scroll', update)
    update()
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', update)
      outer.style.visibility = ''
    }
  }, [openThread, replies, search.open])

  const select = useCallback((entry:Chat, action:MessageAction) => {
    closeSearch()
    focusComposer.current = action === 'message' || action === 'reply'
    setSelection(current => {
      // Only the message itself toggles selection. Reply also works after a long press.
      if (action === 'message' && current?.active === entry.id) return undefined
      const parent = entry.replyTo ?? entry.id
      const open = current?.parent === parent && current.expanded
      if (action === 'thread' && open) return undefined
      return {parent, active:entry.id, expanded:action === 'thread' || !!entry.replyTo || !mobile || open}
    })
  }, [mobile,closeSearch])
  const clear = useCallback((focus = false) => {
    focusComposer.current = focus
    setSelection(undefined)
  }, [])

  useLayoutEffect(() => {
    if (previousLink.current !== messageId) {
      closeSearch()
      previousLink.current = messageId
      setSelection(parent && messageId ? {parent,active:messageId,expanded:true} : undefined)
    } else if (selection && !reply) {
      setSelection(replies.has(selection.parent) ? {...selection,active:selection.parent} : undefined)
    }
  }, [parent,messageId,selection,reply,replies,closeSearch])
  useLayoutEffect(() => {
    if (!focusComposer.current) return
    focusComposer.current = false
    // The reply editor unmounts on dismissal. Focusing the restored draft
    // would immediately reopen the phone keyboard.
    if (!selection && mobileChat.matches) return
    thread.current?.querySelector<HTMLTextAreaElement>('.relay-composer textarea')?.focus({preventScroll:true})
  }, [selection])

  // The reply preview reduces the log height. Follow only the first child as
  // its disclosure opens, then release scrolling to the reader.
  useLayoutEffect(() => {
    const node = log.current!
    const activated = selection !== previousSelection.current
    const appeared = firstReply && !previousFirstReply.current
    previousSelection.current = selection
    previousFirstReply.current = firstReply
    if (search.open || !selection || mobileThread || (!activated && !appeared)) return
    const selected = node.querySelector<HTMLElement>('.thread-entry[data-selected=true]')
    const item = selected?.closest('.thread-item')
    if (!selected || !item) return
    const child = firstReply && selection.parent === selection.active ?
      item.querySelector('.inline-replies .thread-entry') : null
    const reveal = () => {
      const viewport = node.getBoundingClientRect()
      const start = selected.getBoundingClientRect()
      // WebKit may scroll a newly selected row offscreen as focus moves to
      // the composer. A later incoming reply must not pull us back there.
      if (!activated && (start.top >= viewport.bottom || start.bottom <= viewport.top)) return
      const end = child?.getBoundingClientRect().bottom ?? start.bottom
      const visible = Math.min(item.getBoundingClientRect().bottom, end)
      const delta = Math.min(visible - viewport.bottom, start.top - viewport.top)
      if (delta > 0) node.scrollTop += Math.ceil(delta)
      if (visible >= end) observer.unobserve(item)
    }
    // The reply header also reduces the viewport as it opens.
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    if (child) observer.observe(item)
    reveal()
    return () => observer.disconnect()
  }, [selection, mobileThread, firstReply, search.open])

  // A date owns the full run of messages so CSS can keep it pinned until
  // the next date reaches it. Nested threads may cross a day boundary too.
  function days(entries:Message[], render:(entry:Message) => ReactNode, previous?:Message) {
    const groups:ReactNode[] = []
    let i = 0
    while (i < entries.length) {
      const entry = entries[i]
      const date = times.get(entry.createdAt)!.day
      const content:ReactNode[] = []
      do { content.push(render(entries[i++])) }
      while (i < entries.length && times.get(entries[i].createdAt)!.day === date)
      groups.push(<div className="thread-day-group" key={new Date(entry.createdAt).toDateString()}>
        {date && (!previous || date !== times.get(previous.createdAt)!.day) &&
          <div className="thread-day"><time dateTime={entry.createdAt}>{date}</time></div>}
        {content}
      </div>)
      previous = undefined
    }
    return groups
  }

  function message(entry:Message, branch?:Chat[]) {
    const own = ownEntry(entry, userId)
    const sender = own ? members.get(userId) : entry.kind === 'chat' ? members.get(entry.senderId) : row.contact
    const latest = branch?.at(-1)
    const stamp = times.get(entry.createdAt)!
    const reply = latest && times.get(latest.createdAt)!
    return <RelayMessage key={entry.id} entry={entry} userId={userId} enabled={row.active} members={members}
      author={own ? 'You' : sender?.name ?? name(row)} sender={sender}
      time={entry.kind === 'chat' ? stamp.clock : stamp.time} date={entry.kind === 'chat' ? stamp.date : undefined}
      replies={branch} replyTime={reply?.clock} replyDate={reply?.date}
      active={entry.id === selection?.active} expanded={entry.id === openThread}
      matches={search.matches.get(entry.id)} select={select}/>
  }

  return <section className="thread" ref={thread} aria-label={'Conversation with ' + name(row)}>
    <header className="thread-header" data-searching={search.open}>{!search.open && <>{mobileThread ? <IconButton icon={ArrowLeft} className="thread-back" label="Back to conversation"
      onClick={() => clear()}/> : back}{identity(row)}
      <div className="thread-title"><h2>{mobileThread ? 'Thread' : name(row)}</h2>
        {mobileThread ? <small>{name(row)}</small> : row.participants ? <small>{row.participants.length} members</small> :
          row.contact?.email && <small>{row.contact.email}</small>}
      </div>
      {jump && <button type="button" className="jump-latest" aria-label="Jump to latest message" onClick={jumpToLatest}>
        <ArrowDown aria-hidden="true" size={16}/><span>Jump to latest message</span>
      </button>}
      </>}
      <div role="group" aria-label="Conversation tools" className="thread-tools">
        {search.controls}
        {!search.open && !mobileThread && row.active &&
          <AddMember row={row} userId={userId} directory={directory} openGroup={openGroup}/>}
      </div>
    </header>
    <div className="thread-log overlay-scroll" role="log" aria-label="Conversation" ref={log}
      style={members.size >= 100 ? {'--reaction-digits':String(members.size).length+'ch'} as CSSProperties : undefined}
      onScroll={onScroll}>
      {!roots.length && <div className="thread-empty"><span>No messages yet</span></div>}
      <MessageStack branch={mobileThread} count={mobileThread ? replies.get(mobileThread)!.length : roots.length}>
        <div className="thread-history" data-branch={!!mobileThread}>
          {days(roots, entry => {
            const branch = replies.get(entry.id)
            const expanded = openThread === entry.id
            const responses = expanded && branch && <section className="inline-replies" aria-label="Replies">
              {days(branch, child => message(child),entry)}
            </section>
            return <div className="thread-item" key={entry.id} data-open={expanded}
              hidden={!!mobileThread && !expanded} data-full-thread={!!mobileThread && expanded}>
              {message(entry, branch)}
              {search.open ? responses : <Disclosure open={!!responses} animateInitial={false}>{responses}</Disclosure>}
            </div>
          })}
        </div>
      </MessageStack>
    </div>
    {row.active &&
      <RelayComposer userId={userId} row={row} drafts={drafts}
        autoConvert={autoConvert} cancel={() => clear(true)}
        reply={selection && reply?.kind === 'chat' && !reply.deleted ? {
          id:reply.id, parent:selection.parent, author:members.get(reply.senderId)?.name ?? 'Former member',
        } : undefined}/>}
  </section>
})
