import { Button, CountBadge, IconButton } from '../design/controls'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, BellOff, Box, Check, CheckCheck, Inbox, ListFilter, Mail, MessageSquare, Pin, Plus, SquarePen, Users } from 'lucide-react'
import { RecipientField } from './RecipientField'
import { conversations, indexRelay, isMessage, mailConversationId, relayChatClock, relayClock, relayListClock, searchRelay, type RelayHit, type Conversation, type Message, type Notice, type State, type ThreadEntry, type User, workspaceUsers } from '../core'
import { fold } from '../core/search'
import { RelayComposer } from './RelayComposer'
import { relayDrafts, type RelayDraftEditor } from './relayDrafts'
import { MessageStack } from './MessageStack'
import { RelayMessage, type MessageAction } from './RelayMessage'
import { useConversationScroll } from './useConversationScroll'
import { conversationPositions, type ConversationPositions, type Selection } from './relayReading'
import { Disclosure, OverlayPresence } from './OverlayPresence'
import { ActionsMenu } from './ActionsMenu'
import { addChatMember, changeThread, preferences, subscribeRelay } from './relayClient'
import { ConversationRow } from './ConversationRow'
import type { ThreadAction } from './threadSettings'
import { highlightQuery, useThreadSearch } from './ThreadSearch'
import { useEmojiPreference } from './relayPreferences'
import { MessageFilter, type Person } from './MessageFilter'
import { useChatViewport } from './useChatViewport'
import { useRelayMail } from './useRelayMail'
import { compareNames } from './compareNames'
import { EmailComposer } from './EmailComposer'
import { UserAvatar } from './UserAvatar'
import { useMinuteClock } from './useMinuteClock'

type ThreadTarget = {route:string; id?:string}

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
}

const timestamp = new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short'})
const name = (row: Conversation) => row.mail?.subject ?? row.groupName ?? row.contact?.name ?? row.address ?? 'Agent skills'
const last = (row: Conversation) => row.messages.at(-1)
const ownEntry = (entry: ThreadEntry, userId: string) => entry.kind === 'mail' ? entry.own : entry.userId !== userId
const contactPath = (id: string) => 'with/' + encodeURIComponent(id)
const identity = (row: Conversation) => row.mail ? <Mail size={20} aria-hidden="true"/> : row.participants ? <Users size={20} aria-hidden="true"/> : row.contact ? <UserAvatar user={row.contact}/> : row.address ? <Mail size={20} aria-hidden="true"/> : <Box size={20} aria-hidden="true"/>

const DraftPreview = memo(function DraftPreview({editor, fallback}: {
  editor: RelayDraftEditor
  fallback?: string
}) {
  const text = useSyncExternalStore(editor.observe, editor.preview)
  return text ? <><span className="draft-label">Draft</span> {text}</> : fallback
})

type Channel = 'All' | 'Chat' | 'Email'

function ChannelFilter({value, counts, change}: {
  value:Channel; counts:Record<Channel,number>; change:(value:Channel) => void
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open,setOpen] = useState(false)
  return <>
    <IconButton ref={anchor} icon={ListFilter} label="Filter conversations" data-tooltip="left"
      aria-haspopup="menu" aria-expanded={open} aria-pressed={value !== 'All'}
      onClick={() => setOpen(!open)} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true) }
      }}/>
    <OverlayPresence>
      {open && <ActionsMenu anchor={anchor.current!} label="Conversation type" close={setOpen}>
        {(['All','Chat','Email'] as const).map(channel =>
          <button key={channel} type="button" role="menuitemradio" aria-checked={channel === value} tabIndex={-1}
            onClick={() => {
              anchor.current?.focus({preventScroll:true})
              setOpen(false)
              change(channel)
            }}>
            <Check aria-hidden="true" className={channel === value ? undefined : 'invisible'}/>{channel}<CountBadge className="ml-auto" value={counts[channel]} aria-label={counts[channel] + ' unread'}/>
          </button>)}
      </ActionsMenu>}
    </OverlayPresence>
  </>
}

export function Messenger({state, userId, received, sent, route, navigate, mark, error, mobile, unreadMessages, paneOpen}: Props) {
  const [query, setQuery] = useState('')
  const [autoConvert] = useEmojiPreference(userId)
  const [channel,setChannel] = useState<Channel>('All')
  const [senders, setSenders] = useState<ReadonlySet<string>>(new Set())
  const peer = channel === 'Email' && senders.size === 1 ? state.users.find(user => senders.has(user.id)) : undefined
  const {history, mail:actions, receipts, readMail, retainThread} = useRelayMail(userId, query, peer)
  const settings = useSyncExternalStore(subscribeRelay,preferences(userId).get)
  const groups = useMemo(() => {
    const result = conversations(state, userId, received, sent, history)
    for (const [id,flags] of settings) {
      const row = result.get(id)
      const through = flags.cleared
      if (!row || !through) continue
      row.messages = row.messages.filter(entry => Date.parse(entry.createdAt) > through)
    }
    for (const row of result.values()) {
      if (!row.mail) continue
      if (!row.messages.length) result.delete(row.id)
      else {
        const ids = new Set(row.messages.map(entry => entry.id))
        row.unread = row.unread.filter(id => !receipts.has(id) && ids.has(id))
      }
    }
    return result
  }, [state.users, state.grants, userId, received, sent, history, settings, receipts])
  // Keep an existing empty contact in its original slot through its first
  // outgoing messages. Re-rank on the next visit, or on an incoming message.
  const [emptyChats] = useState(() => new Set([...groups.values()].filter(row => !row.messages.length).map(row => row.id)))
  const members = useMemo(() => new Map(state.users.map(user => [user.id, user])), [state.users])
  const directory = useMemo(() => {
    const people: Person[] = workspaceUsers(state).map(user => {
      const address = history?.directory?.[user.id] || user.email
      return {id:user.id, user, name:user.name, address, terms:[fold(user.name), fold(address ?? '')]}
    })
    const known = new Set(people.map(person => person.id))
    for (const {mail} of groups.values()) {
      for (const [id,address] of mail?.people ?? []) {
        if (known.has(id)) continue
        known.add(id)
        people.push({id, name:address, address, terms:[fold(address)]})
      }
    }
    return people.sort(compareNames)
  }, [groups, state.users, state.grants, history])

  const sorted = useMemo(() => {
    const rank = (row:Conversation) => {
      if (emptyChats.has(row.id) && row.messages.every(entry => ownEntry(entry,userId))) return
      return last(row)
    }
    const matchesSender = (row:Conversation) => {
      if (!senders.size || senders.has(row.id)) return true
      if (row.mail) {
        for (const id of senders) if (row.mail.people.has(id)) return true
      }
      return row.participants?.some(id => id !== userId && senders.has(id)) ||
        senders.has(userId) && row.messages.some(entry => ownEntry(entry,userId))
    }
    return Array.from(groups.values()).filter(row =>
      (channel === 'All' || (channel === 'Email') === !!row.mail) &&
      (!settings.get(row.id)?.cleared || row.messages.length) &&
      matchesSender(row)
    ).sort((a, b) => {
      const pinned = Number(!!settings.get(b.id)?.pinned) - Number(!!settings.get(a.id)?.pinned)
      if (pinned) return pinned
      const x = rank(a), y = rank(b)
      if (x && y) return Date.parse(y.createdAt) - Date.parse(x.createdAt)
      return x ? -1 : y ? 1 : compareNames({name:name(a)}, {name:name(b)})
    })
  }, [groups, senders, userId, settings, emptyChats, channel])

  const term = fold(query)
  const searching = !!term
  const index = useMemo(() => searching ? indexRelay(sorted) : [], [searching, sorted])
  const rows = useMemo<RelayHit[]>(() => term ? searchRelay(index, term) : sorted.map(row => ({row})),
    [term, sorted, index])
  const [target, setTarget] = useState<ThreadTarget>()
  const destination = target?.route === route ? target : undefined
  const selected = useMemo(() => route && !route.startsWith('with/') &&
    received.find(n => encodeURIComponent(n.id) === route), [route, received])
  const source = useMemo(() => {
    if (selected && isMessage(selected)) return groups.get(selected.kind === 'chat' && selected.groupId || selected.senderId || '')
    if (route.startsWith('with/')) {
      try { return groups.get(decodeURIComponent(route.slice(5))) } catch { return undefined }
    }
  }, [route, selected, groups])
  // Keep the chat and the selected email thread paired for in-thread search.
  // Changing channels must not discard an unsent draft or a reading position.
  const [view,setView] = useState<{route:string; email:boolean; thread?:string}>()
  useEffect(() => {
    if (view && view.route !== route) setView(undefined)
  }, [route,view])
  const override = view?.route === route ? view : undefined
  const email = override?.email ?? !!source?.mail
  const chatRow = source?.mail ? source.contact && groups.get(source.contact.id) : source
  const latestMail = useMemo(() => {
    if (!chatRow?.active || !chatRow.contact) return
    let newest:Conversation | undefined
    for (const row of groups.values()) {
      if (!row.mail?.people.has(chatRow.id)) continue
      if (!newest || Date.parse(last(row)!.createdAt) > Date.parse(last(newest)!.createdAt)) newest = row
    }
    return newest
  }, [chatRow,groups])
  const mailRow = override?.thread ? groups.get(override.thread) : source?.mail ? source : latestMail
  const current = email ? mailRow : chatRow
  const openMailId = current?.mail && current.id
  useEffect(() => { if (openMailId) retainThread(openMailId) }, [openMailId,retainThread])
  const switchSearch = useCallback((email:boolean) => {
    setView({route,email,thread:mailRow?.id})
  }, [route,mailRow])
  const switchChannel = useCallback((email:boolean) => {
    if (!chatRow) return
    if (email) setQuery('')
    setChannel(email ? 'Email' : 'All')
    setSenders(new Set(email ? chatRow.participants?.filter(id => id !== userId) ?? [chatRow.id] : []))
    setView({route,email,thread:email ? latestMail?.id : mailRow?.id})
  }, [route,chatRow,userId,latestMail,mailRow])
  const mail = useMemo(() => ({...actions,directory}), [actions,directory])
  const threadMail = useMemo<typeof mail>(() => ({
    ...mail,
    onSent(account,header) {
      mail.onSent(account,header)
      setView({route,email:true,thread:mailConversationId(header)})
    },
  }), [mail,route])
  const counts = useMemo(() => {
    const totals = {All:0,Chat:0,Email:0}
    for (const row of groups.values()) {
      const count = row.unread.length || Number(!!settings.get(row.id)?.unread)
      totals[row.mail ? 'Email' : 'Chat'] += count
      totals.All += count
    }
    return totals
  }, [groups,settings])
  // The command acknowledgement and the first socket batch can arrive in
  // either order. Keep the new route in a loading state until it has history.
  const [joining,setJoining] = useState<string>()
  const openGroup = useCallback((id:string) => {
    const path = contactPath(id)
    setJoining(path)
    navigate('relay/' + path)
  }, [navigate])
  useEffect(() => { if (current?.participants && joining === route) setJoining(undefined) }, [current,joining,route])
  const [chat, setChat] = useState(false)
  const [chatQuery, setChatQuery] = useState('')
  const collapse = paneOpen && !!route
  const [marking, setMarking] = useState(false)
  const [listError,setListError] = useState('')
  const reminders = Array.from(settings.values()).some(flags => flags.unread)
  async function readAll() {
    setMarking(true)
    setListError('')
    try {
      if (counts.Email) readMail([...groups.values()].flatMap(row => row.mail ? row.unread : []))
      if (unreadMessages.length) await mark(unreadMessages.map(message => message.id))
      if (reminders) await changeThread(userId,{peer:'',action:'readAll'})
    } catch { setListError('Could not mark all conversations as read.') }
    finally { setMarking(false) }
  }
  const positions = useMemo(() => conversationPositions(userId), [userId])
  const drafts = useMemo(() => relayDrafts(userId), [userId])
  useEffect(drafts.watch, [drafts])
  async function update(row:Conversation,action:ThreadAction) {
    const peer = row.id
    if (action === 'read' && row.unread.length) {
      if (row.mail) readMail(row.unread)
      else await mark(row.unread)
    }
    if (action === 'read' && !settings.get(peer)?.unread) return
    const latest = last(row)
    await changeThread(userId,{peer,action,through:action === 'delete' ? (latest ? Date.parse(latest.createdAt) : Date.now()) : undefined})
    if (action === 'delete') {
      if (!row.mail) drafts.clear(peer)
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
  const contacts = useRef<HTMLDivElement>(null)
  const contactsScrolled = useRef(false)
  useChatViewport(contacts, mobile)
  const hasMessages = received.length + sent.length > 0 || !!history?.items.length
  const now = useMinuteClock(hasMessages)
  const listTime = useMemo(() => relayListClock(now), [now])
  const listDetail = useMemo(() => relayChatClock(now), [now])
  const opening = useRef<string>()
  const unread = current?.unread
  useEffect(() => {
    const batch = unread?.length ? JSON.stringify(unread) : undefined
    if (unread && batch && opening.current !== batch) {
      if (current?.mail) readMail(unread)
      else void mark(unread)
    }
    opening.current = batch
  }, [mark, unread, current, readMail])

  // Even a no-op scrollTop write forces layout while the search results change.
  useLayoutEffect(() => {
    if (!contactsScrolled.current || !contacts.current) return
    contacts.current.scrollTop = 0
    contactsScrolled.current = false
  }, [senders, term, channel])
  const back = useMemo(() => <IconButton icon={ArrowLeft} className="thread-back" label="Back to Relay"
    onClick={() => navigate('relay')}/>, [navigate])
  return <section className="messages messenger" aria-label="Relay" data-detail={!!route} data-collapsed={collapse}>
    {(!mobile || route) && <h1 className="sr-only">Relay</h1>}
    <aside aria-label="Conversations">
      {mobile && <header className="relay-tools"><h1>Relay</h1></header>}
      <header className="conversation-tools">
        <MessageFilter directory={directory} selected={senders} change={setSenders} query={query} search={setQuery}/>
        <ChannelFilter value={channel} counts={counts} change={value => {
          setChannel(value)
          if (peer && value !== 'Email') setSenders(new Set())
        }}/>
        <IconButton icon={CheckCheck} label="Mark all as read" data-tooltip="left"
          disabled={marking || !unreadMessages.length && !reminders && !counts.Email} onClick={readAll}/>
        <IconButton icon={SquarePen} label="New" data-tooltip="left" onClick={() => {
          setChat(false)
          setChatQuery('')
          navigate('relay/compose')
        }}/>
      </header>
      <div className="contact-list overlay-scroll" ref={contacts}
        onScroll={event => { contactsScrolled.current = event.currentTarget.scrollTop !== 0 }}>
        {rows.map(({row, match, snippet}) => {
          const latest = last(row)
          const date = latest && new Date(latest.createdAt)
          const sentAt = date && timestamp.format(date)
          const detail = date && listDetail(date.getTime())
          const entry = match ?? latest
          const body = entry?.kind === 'mail' ? entry.body?.trimStart().slice(0, 180) : undefined
          const excerpt = snippet ?? (body || entry?.message)
          const preview = entry?.kind === 'mail' && !snippet && !body ? row.contact?.name ?? row.address :
            entry && (ownEntry(entry, userId) ? 'You: ' : '') + excerpt
          const flags = settings.get(row.id)
          const count = row.unread.length || Number(!!flags?.unread)
          return <ConversationRow key={row.id} name={name(row)} mobile={mobile} current={current === row}
              flags={flags} unread={count} change={action => update(row,action)}
              open={() => {
                if (current === row && flags?.unread) void update(row,'read').catch(() => setListError('Could not clear the unread marker.'))
                const saved = positions.get(row, entry?.kind === 'mail')
                const resume = !match && (saved.selection || saved.main?.end === false)
                if (resume && current === row) return
                const to = !resume && entry && entry.kind !== 'mail' && entry.userId === userId
                  ? encodeURIComponent(entry.id) : contactPath(row.id)
                setView(undefined)
                setTarget({route:to, id:match?.id})
                navigate('relay/' + to)
              }}>
              {identity(row)}
              <span className="contact-copy" data-email={!!row.mail}>
                <span><strong>{highlightQuery(name(row),query.trim())}</strong>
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
                    {row.active && !match ? <DraftPreview editor={drafts.get(row.id)} fallback={preview}/> : preview && highlightQuery(preview,query.trim())}
                  </span>
                </span>
              </span>
          </ConversationRow>
        })}
        {!rows.length && <div className="thread-empty">
          <span>{senders.size || term || channel !== 'All' ? 'No matching messages' : 'No other workspace members'}</span>
          {(!!senders.size || !!term || channel !== 'All') && <Button type="button" variant="outline" onClick={() => {
            setQuery('')
            setChannel('All')
            setSenders(new Set())
          }}>Show all messages</Button>}
        </div>}
        {(listError || error) && <div role="alert">{listError || error}</div>}
      </div>
    </aside>
    {source ? <Thread openGroup={openGroup} key={source.id} email={email} switchChannel={switchChannel}
        switchSearch={switchSearch} mailRow={mailRow} chatRow={chatRow}
        now={now} members={members} mobile={mobile} mail={threadMail} autoConvert={autoConvert}
        target={destination} sidebarQuery={destination?.id ? query : ''} messageId={selected ? selected.id : destination?.id}
        positions={positions} row={chatRow ?? source} userId={userId} back={back} drafts={drafts}/> :
      route === 'compose' ? <section className="thread new-message">
        <header className="thread-header">{back}<h2>{chat ? 'New chat' : 'New email'}</h2>
          <div role="group" aria-label="Channel" className="channel">
            <IconButton icon={MessageSquare} label="Chat" aria-pressed={chat} onClick={() => setChat(true)}/>
            <IconButton icon={Mail} label="Email" aria-pressed={!chat} onClick={() => setChat(false)}/>
          </div>
        </header>
        <EmailComposer hidden={chat} userId={userId} autoConvert={autoConvert} {...mail}/>
        {chat && <div className="thread-email">
          <RecipientField chat options={directory.filter(person => person.user && person.id !== userId)}
            query={chatQuery} search={setChatQuery} choose={id => {
              const route = contactPath(id)
              setView(undefined)
              setTarget({route})
              navigate('relay/' + route)
            }}/>
        </div>}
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
  const choices = directory.filter(({id,user}) => user && id !== userId && id !== row.id && !row.participants?.includes(id))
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

type Chat = Extract<ThreadEntry, {kind:'chat'}>

// Filtering the contact list should not reconcile the visible message history.
const Thread = memo(function Thread({openGroup,row, mailRow, chatRow, email, switchChannel, switchSearch, positions, userId, drafts, back, messageId, target, sidebarQuery, mail, autoConvert, mobile, members, now}: {
  openGroup:(id:string) => void
  email:boolean; mailRow?:Conversation; chatRow?:Conversation
  switchChannel:(email:boolean) => void; switchSearch:(email:boolean) => void
  members:ReadonlyMap<string,User>
  now:number
  mobile:boolean
  mail: ReturnType<typeof useRelayMail>['mail'] & {directory:Person[]}; autoConvert:boolean
  positions: ConversationPositions
  target?:ThreadTarget; sidebarQuery:string; messageId?: string; row: Conversation; userId: string; drafts: ReturnType<typeof relayDrafts>; back: ReactNode
}) {
  const linked = messageId ? row.messages.find(entry => entry.id === messageId) : undefined
  const parent = linked && linked.kind === 'chat' ? linked.replyTo : undefined
  const historyRow = useMemo(() => email ? mailRow ?? {...row,messages:[]} : row, [email,mailRow,row])
  const entries = useMemo(() => chatRow && mailRow ?
    [...chatRow.messages,...mailRow.messages].sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)) :
    historyRow.messages, [chatRow,mailRow,historyRow])
  const reading = positions.get(historyRow,email)
  // The query spans both channels, while each history has its own scroll anchor.
  const [searchReading] = useState(() => positions.get(row,!row.active && !!row.address))
  // A deep link targets a specific message on arrival. Reloading that same
  // history entry should resume wherever the reader subsequently scrolled.
  const [resumeLink] = useState(() => messageId && (reading.main || reading.branch) &&
    history.state?.relayUser === userId && history.state?.relayMessage === messageId ? messageId : undefined)
  const [selection, setSelection] = useState<Selection | undefined>(() => messageId && !resumeLink ?
    (parent ? {parent, active:messageId, expanded:true} : undefined) : reading.selection)
  const previousSelection = useRef(selection)
  const previousLink = useRef(target ?? messageId)
  const focusComposer = useRef(false)
  const thread = useRef<HTMLElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const search = useThreadSearch(entries, log, sidebarQuery, searchReading, email, switchSearch)
  const {roots, replies} = useMemo(() => {
    const roots: ThreadEntry[] = []
    const replies = new Map<string, Chat[]>()
    const ids = new Set(historyRow.messages.map(item => item.id))
    for (const item of historyRow.messages) {
      if (item.kind === 'chat' && item.replyTo && ids.has(item.replyTo)) {
        const branch = replies.get(item.replyTo) ?? []
        branch.push(item)
        replies.set(item.replyTo, branch)
      } else roots.push(item)
    }
    return {roots, replies}
  }, [historyRow])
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
  const {jump,jumpToLatest,onScroll} = useConversationScroll({
    log,row:historyRow,positions,reading,resumeLink,selection:email ? undefined : selection,mobileThread,messageId,userId,searching:search.open,
    expand:(parent,active) => setSelection({parent,active,expanded:true}),
  })

  const select = useCallback((entry:Chat, action:MessageAction) => {
    search.close()
    focusComposer.current = action === 'message' || action === 'reply'
    setSelection(current => {
      // Only the message itself toggles selection. Reply also works after a long press.
      if (action === 'message' && current?.active === entry.id) return undefined
      const parent = entry.replyTo ?? entry.id
      const open = current?.parent === parent && current.expanded
      if (action === 'thread' && open) return undefined
      return {parent, active:entry.id, expanded:action === 'thread' || !!entry.replyTo || !mobile || open}
    })
  }, [mobile,search.close])
  const clear = useCallback((focus = false) => {
    focusComposer.current = focus
    setSelection(undefined)
  }, [])

  useLayoutEffect(() => {
    if (previousLink.current !== (target ?? messageId)) {
      search.close()
      previousLink.current = target ?? messageId
      setSelection(parent && messageId ? {parent,active:messageId,expanded:true} : undefined)
    } else if (selection && !reply) {
      setSelection(replies.has(selection.parent) ? {...selection,active:selection.parent} : undefined)
    }
  }, [parent,messageId,target,linked,selection,reply,replies,search.close])
  useLayoutEffect(() => {
    if (!focusComposer.current) return
    focusComposer.current = false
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
  function days(entries:ThreadEntry[], render:(entry:ThreadEntry) => ReactNode, previous?:ThreadEntry) {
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
          <time className="thread-day" dateTime={entry.createdAt}>{date}</time>}
        {content}
      </div>)
      previous = undefined
    }
    return groups
  }

  function message(entry:ThreadEntry, branch?:Chat[]) {
    const own = ownEntry(entry, userId)
    const sender = own ? members.get(userId) : entry.kind === 'chat' ? members.get(entry.senderId) : entry.kind === 'skills' ? row.contact :
      row.contact?.email?.toLowerCase() === entry.from.toLowerCase() ? row.contact : undefined
    const latest = branch?.at(-1)
    const stamp = times.get(entry.createdAt)!
    const reply = latest && times.get(latest.createdAt)!
    return <RelayMessage key={entry.id} entry={entry} userId={userId} enabled={row.active} members={members}
      author={own ? 'You' : entry.kind === 'mail' ? entry.from : sender?.name ?? name(row)} sender={sender}
      time={entry.kind === 'chat' ? stamp.clock : stamp.time} date={entry.kind === 'chat' ? stamp.date : undefined}
      replies={branch} replyTime={reply?.clock} replyDate={reply?.date}
      active={entry.id === selection?.active} expanded={entry.id === openThread}
      matches={search.matches.get(entry.id)} select={select}/>
  }

  return <section className="thread" ref={thread} aria-label={'Conversation with ' + name(historyRow)}>
    <header className="thread-header" data-searching={search.open}>{!search.open && <>{mobileThread ? <IconButton icon={ArrowLeft} className="thread-back" label="Back to conversation"
      onClick={() => clear()}/> : back}{identity(historyRow)}
      <div className="thread-title"><h2>{mobileThread ? 'Thread' : name(historyRow)}</h2>
        {mobileThread ? <small>{name(row)}</small> : row.participants ? <small>{row.participants.length} members</small> :
          row.contact?.email && <small>{row.contact.email}</small>}
      </div>
      {jump && <button type="button" className="jump-latest" aria-label="Jump to latest message" onClick={jumpToLatest}>
        <ArrowDown aria-hidden="true" size={16}/><span>Jump to latest message</span>
      </button>}
      </>}
      <div role="group" aria-label="Channel" className="channel">
        {search.controls}
        {!search.open && !mobileThread && (row.active || row.address) && <>
          {row.active && !email && <AddMember row={row} userId={userId} directory={mail.directory} openGroup={openGroup}/>}
          {row.active && <IconButton icon={MessageSquare} label="Chat" data-tooltip="left"
            aria-pressed={!email} onClick={() => { if (email) switchChannel(false) }}/>}
          <IconButton icon={Mail} label="Email" data-tooltip="left"
            aria-pressed={email} onClick={() => { if (!email) {clear(); switchChannel(true)} }}/>
        </>}
      </div>
    </header>
    <div className="thread-log overlay-scroll" role="log" aria-label="Conversation" ref={log}
      style={members.size >= 100 ? {'--reaction-digits':String(members.size).length+'ch'} as CSSProperties : undefined}
      onScroll={onScroll}>
      {!email && !roots.length && <div className="thread-empty"><span>No messages yet</span></div>}
      <MessageStack key={email ? 'mail' : 'chat'} branch={mobileThread} count={mobileThread ? replies.get(mobileThread)!.length : roots.length}>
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
    {(row.active || row.address) &&
      <EmailComposer hidden={!email} userId={userId} contact={row.contact} participants={row.participants}
        address={row.contact ? undefined : row.address} autoConvert={autoConvert} {...mail}/>}
    {row.active && !email &&
      <RelayComposer userId={userId} row={row} drafts={drafts}
        autoConvert={autoConvert} replyTo={reply?.kind === 'chat' && !reply.deleted ? selection?.parent : undefined}
        replyAuthor={reply?.kind === 'chat' ? members.get(reply.senderId)?.name ?? 'Former member' : undefined} cancel={() => clear(true)}/>}
  </section>
})
