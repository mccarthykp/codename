import { IconButton } from '../design/controls'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Box, ChevronRight, Mail, Reply, SmilePlus } from 'lucide-react'
import { reactTo } from './relayClient'
import { rankedReactions, type ThreadEntry, type User } from '../core'
import { ReactionPicker } from './Emoji'
import { MessageActions } from './MessageActions'
import { Disclosure, OverlayPresence } from './OverlayPresence'
import { RelayAttachments } from './RelayComposer'
import { initials, UserAvatar } from './UserAvatar'
import { highlighted, type ThreadMatches } from './ThreadSearch'
import { TooltipLabel } from './WorkspaceTooltip'

type Chat = Extract<ThreadEntry, {kind:'chat'}>
export type MessageAction = 'message' | 'hold' | 'reply' | 'thread'
type Props = {
  entry:ThreadEntry
  matches?:ThreadMatches
  author:string
  userId:string
  enabled:boolean
  active:boolean
  expanded?:boolean
  sender?:User
  time:string
  date?:string
  members:ReadonlyMap<string,User>
  replies?:Chat[]
  replyTime?:string
  replyDate?:string
  select:(entry:Chat, action:MessageAction) => void
}

function Timestamp({at,time,date,summary}:{at:string;time?:string;date?:string;summary?:boolean}) {
  const [shown,setShown] = useState(false)
  if (!date) return <time dateTime={at}>{time}</time>
  const label = date + ' at ' + time
  const today = date === 'Today'
  const stamp = <time className="chat-time" dateTime={at} aria-label={label}>
    {time}{!today && <span className="chat-date" aria-hidden="true" data-date={date}/>}
  </time>
  // The reply summary already owns its button. Individual dates can also
  // be revealed without selecting a message or opening the reply composer.
  if (summary || today) return stamp
  return <button type="button" className="time-reveal" aria-label={label} aria-pressed={shown}
    onClick={() => setShown(!shown)} onBlur={() => setShown(false)}
    onKeyDown={event => { if (event.key === 'Escape') setShown(false) }}>
    {stamp}
  </button>
}

const names = new Intl.ListFormat(undefined, {type:'conjunction'})

function isBody(node:HTMLElement, target:EventTarget) {
  // A portaled picker or file preview can still bubble through the message.
  return target instanceof Element && node.contains(target) && !target.closest('button, a, input')
}

export const RelayMessage = memo(function RelayMessage({entry, author, userId, enabled, active,
  sender, members, time, date, expanded, replies, replyTime, replyDate, select, matches}:Props) {
  const replyCount = replies?.length ?? 0
  const latest = replies?.at(-1)
  const countLabel = replyCount + (replyCount === 1 ? ' reply' : ' replies')
  const chat = entry.kind === 'chat' ? entry : undefined
  const interactive = enabled && !chat?.deleted && !chat?.addedId && chat
  const header = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [popup, setPopup] = useState<'header' | 'row'>()
  const [error, setError] = useState('')
  const id = useId()
  const close = useCallback(() => setPopup(undefined), [])
  const hold = useRef<{id:number; x:number; y:number; timer:number}>()
  const held = useRef(false)
  const [peek, setPeek] = useState<HTMLButtonElement>()
  useEffect(() => {
    if (!peek) return
    const events = new AbortController()
    const options = {capture:true, signal:events.signal}
    const dismiss = () => setPeek(undefined)
    window.addEventListener('pointerdown', dismiss, options)
    window.addEventListener('keydown', dismiss, options)
    window.addEventListener('scroll', dismiss, options)
    window.addEventListener('resize', dismiss, options)
    return () => events.abort()
  }, [peek])
  const cancel = useCallback(() => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    hold.current = undefined
  }, [])
  useEffect(() => cancel, [cancel])
  useEffect(() => { if (!enabled || chat?.deleted) close() }, [enabled, chat?.deleted, close])

  useLayoutEffect(() => {
    // Removing the last chip can leave an open picker without its anchor.
    if (popup === 'row' && !chat?.reactions) {
      trigger.current = header.current
      setPopup('header')
    }
  }, [popup, chat?.reactions])

  function press(event:PointerEvent<HTMLDivElement>) {
    cancel()
    held.current = false
    if (!event.isPrimary || event.pointerType === 'mouse') return
    if (!event.currentTarget.contains(event.target as Node)) return
    const chip = (event.target as Element).closest<HTMLButtonElement>('.reaction-chip')
    // Reactions in archived conversations stay inspectable, even when read-only.
    if (!chip && (!interactive || !isBody(event.currentTarget, event.target))) return
    hold.current = {id:event.pointerId, x:event.clientX, y:event.clientY, timer:window.setTimeout(() => {
      held.current = true
      hold.current = undefined
      if (chip) setPeek(chip)
      else if (interactive) select(interactive, 'hold')
    }, 420)}
  }

  async function react(emoji:string) {
    setError('')
    try {
      if (entry.kind === 'chat') await reactTo(userId,entry,emoji)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your reaction.')
    }
  }

  function revealReactions() {
    // The first reaction adds a row below the message. Wait for the picker
    // to close so its cells stay under the pointer while picking more.
    if (!chat?.reactions) return
    const message = header.current?.closest('.thread-entry')
    const log = message?.closest('.thread-log')
    if (!message || !log) return
    const {top, bottom} = message.getBoundingClientRect()
    const viewport = log.getBoundingClientRect()
    if (top >= viewport.top && top < viewport.bottom && bottom > viewport.bottom) {
      log.scrollTop += Math.ceil(Math.min(bottom - viewport.bottom, top - viewport.top))
    }
  }

  function pickerButton(place:'header' | 'row') {
    return <IconButton icon={SmilePlus} ref={place === 'header' ? header : undefined}
      className="emoji-button reaction-trigger"
      label={place === 'header' ? 'Add reaction' : 'Add another reaction'}
      aria-expanded={popup === place} aria-haspopup="dialog" aria-controls={popup === place ? id : undefined}
      onClick={event => {
        trigger.current = event.currentTarget
        setPopup(current => current === place ? undefined : place)
      }}/>
  }

  const actions = chat?.reactions && <div className="entry-actions">
    <div className="reaction-strip">
      {rankedReactions(chat.reactions).map(([glyph, users]) => {
        const label = names.format(users.map(id => members.get(id)?.name ?? 'Former member'))
        return <button type="button" className="reaction-chip" key={glyph} aria-disabled={!interactive}
          aria-description={label} data-tooltip="above" data-tooltip-label={label}
          data-peek={peek?.dataset.glyph === glyph} data-glyph={glyph}
          aria-pressed={users.includes(userId)} onClick={() => { if (interactive) void react(glyph) }}>
          <span>{glyph}</span><span className="reaction-count">{users.length}</span>
        </button>
      })}
    </div>
    {interactive && pickerButton('row')}
  </div>

  return <div className="thread-entry" data-message-id={entry.id} data-deleted={chat?.deleted} data-own={entry.kind === 'mail' ? entry.own : entry.userId !== userId}
    data-interactive={!!interactive} data-selected={active} data-reacting={!!popup}
    onPointerDown={press} onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
    onPointerMove={event => {
      const start = hold.current
      if (start && (event.pointerId !== start.id || Math.hypot(start.x - event.clientX, start.y - event.clientY) > 10)) cancel()
    }}
    onContextMenu={event => { if (held.current || hold.current) event.preventDefault() }}
    onMouseDown={event => {
      // A repeated click would otherwise select a word before the click fires.
      // Leave the first press alone so dragging still selects text.
      if (interactive && event.button === 0 && event.detail > 1 && isBody(event.currentTarget, event.target)) {
        event.preventDefault()
      }
    }}
    onClickCapture={event => {
      // Showing the composer may slide a button under a held finger. Consume
      // that release before it can click the button. Keyboard clicks have no detail.
      if (!held.current || !event.detail) return
      held.current = false
      event.preventDefault()
      event.stopPropagation()
    }}
    onClick={event => {
      if (interactive && isBody(event.currentTarget, event.target) && !window.getSelection()?.toString()) {
        select(interactive, 'message')
      }
    }}>
    <div className="entry-face">
      {sender ? <UserAvatar user={sender}/> :
        <span className="avatar" aria-hidden="true"><span>{initials(author)}</span></span>}
    </div>
    <div className="entry-meta">
      <strong>{author}</strong>
      {entry.kind === 'mail' && <span className="thread-event"><Mail size={13}/> Email</span>}
      {entry.kind === 'skills' && <span className="thread-event"><Box size={13}/> Skills</span>}
      <div className="entry-stamp">
        <Timestamp at={entry.createdAt} date={date} time={time}/>
        {interactive && <span className="entry-controls">
          {pickerButton('header')}
          <IconButton icon={Reply} className="thread-reply" label="Reply"
            onClick={() => select(interactive, 'reply')}/>
          {interactive.senderId === userId && <MessageActions entry={interactive} userId={userId}/>}
        </span>}
      </div>
    </div>
    {interactive ? <p role="button" tabIndex={0} aria-pressed={active}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        select(interactive, 'message')
      }}>{highlighted(entry.message,matches)}{chat?.edited && <small> (edited)</small>}</p> :
      <p>{highlighted(entry.message,matches)}{chat?.edited && <small> (edited)</small>}</p>}
    {entry.kind === 'mail' && entry.body && <p className="mail-body">{highlighted(entry.body,matches,'body')}</p>}
    {!!chat?.attachments?.length && <RelayAttachments entry={chat} userId={userId}/>}
    {chat && <Disclosure open={!!actions} animateInitial={false}>{actions}</Disclosure>}
    {chat && !chat.replyTo && <Disclosure open={!!latest} animateInitial={false}>
      {latest && <button type="button" className="thread-reply reply-summary"
        aria-expanded={!!expanded} aria-label={countLabel} onClick={() => select(chat, 'thread')}>
        <ChevronRight size={14} aria-hidden="true"/>
        <span className="reply-count">{countLabel}</span>
        <Timestamp summary at={latest.createdAt} date={replyDate} time={replyTime}/>
      </button>}
    </Disclosure>}
    <OverlayPresence>
      {peek && peek.dataset.tooltipLabel && chat?.reactions?.[peek.dataset.glyph!] &&
        createPortal(<TooltipLabel trigger={peek} text={peek.dataset.tooltipLabel} shortcut={null}/>, document.body)}
    </OverlayPresence>
    {error && <small role="alert">{error}</small>}
    <OverlayPresence onExited={revealReactions}>
      {interactive && popup && <ReactionPicker id={id} anchor={trigger} userId={userId} reactions={interactive.reactions}
        choose={react} close={close}/>}
    </OverlayPresence>
  </div>
})
