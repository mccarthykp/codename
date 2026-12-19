import { memo, useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Reply, X } from 'lucide-react'
import type { Conversation, Notice } from '../core'
import { filesFor, sendChat } from './relayClient'
import { validateRelayFiles, type RelayFile } from '../core/relayFiles'
import { AttachmentPicker, useAttachmentDrop } from './AttachmentPicker'
import { DraftAttachment } from './DraftAttachment'
import { useEmoji } from './Emoji'
import { Disclosure } from './OverlayPresence'
import './relayComposer.css'

export type RelayDraft = {value:string; files:RelayFile[]}
const empty: RelayDraft = {value:'', files:[]}

interface Props {
  row: Conversation
  userId: string
  drafts: Map<string, RelayDraft>
  autoConvert: boolean
  replyTo?: string
  replyAuthor?: string
  cancel: () => void
}

export function RelayComposer(props: Props) {
  return <div className="relay-composer">
    <Disclosure open={!!props.replyTo} animateInitial={false}>
      <div className="reply-target">
        <Reply size={14} aria-hidden="true"/>
        <span>Reply to {props.replyAuthor}</span>
        <button type="button" className="icon-button" aria-label="Cancel reply" onClick={props.cancel}><X/></button>
      </div>
    </Disclosure>
    <DraftForm key={props.replyTo ?? ''} {...props}/>
  </div>
}

function DraftForm({row, userId, drafts, autoConvert, replyTo, replyAuthor, cancel}: Props) {
  const input = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLFormElement>(null)
  const key = JSON.stringify([row.id, replyTo])
  const [draft, setDraft] = useState(() => drafts.get(key) ?? empty)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const {value, files} = draft
  const ready = !busy && (!!value.trim() || files.length > 0)

  const update = useCallback((patch:Partial<RelayDraft>) => {
    const next = {...(drafts.get(key) ?? empty), ...patch}
    if (next.value || next.files.length) drafts.set(key, next)
    else drafts.delete(key)
    setDraft(next)
    setError('')
  }, [drafts, key])

  const change = useCallback((value:string) => update({value}), [update])
  const emoji = useEmoji({userId, input, value, change, autoConvert, disabled:busy})
  const addFiles = useCallback((items:File[]) => {
    if (!items.length) return
    const next = [...(drafts.get(key) ?? empty).files, ...items.map(file => ({id:crypto.randomUUID(), file}))]
    try {
      validateRelayFiles(next)
      update({files:next})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add files.')
    }
  }, [drafts, key, update])

  useAttachmentDrop(card, '.thread', {addFiles, disabled:busy})

  async function send(event:FormEvent) {
    event.preventDefault()
    if (!ready) return
    input.current?.focus({preventScroll:true})
    setBusy(true)
    setError('')
    try {
      await sendChat(userId, row.id, value, files, replyTo)
      if (drafts.get(key) === draft) update(empty)
      input.current?.focus({preventScroll:true})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send message.')
    } finally {
      setBusy(false)
    }
  }

  const target = replyTo ? 'Reply to ' + replyAuthor : 'Message ' + row.contact?.name
  return <form className="composer-card" ref={card} onSubmit={send}
    aria-label={replyTo ? 'Thread reply' : 'Chat input'} aria-busy={busy}>
    {!!files.length && <div className="draft-files overlay-scroll" role="group" aria-label="Attachments">
      {files.map(({id, file}) => <DraftAttachment key={id} file={file} disabled={busy} rasterOnly
        remove={() => update({files:files.filter(item => item.id !== id)})}/>)}
    </div>}
    <div className="composer-draft">
      <textarea ref={input} value={value} rows={2} maxLength={8000} readOnly={busy}
        aria-label={target} placeholder="Message..." {...emoji.textareaProps} onChange={emoji.onChange}
        onPaste={event => {
          if (busy) return
          const data = event.clipboardData
          const pasted = data.files.length ? Array.from(data.files)
            : Array.from(data.items, item => item.getAsFile()).filter((file):file is File => !!file)
          if (!pasted.length) return
          event.preventDefault()
          addFiles(pasted)
        }} onKeyDown={event => {
          emoji.onKeyDown(event)
          if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Escape' && replyTo) {
            event.preventDefault()
            event.stopPropagation()
            cancel()
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (!event.repeat) card.current?.requestSubmit()
          }
        }}/>
    </div>
    <div className="composer-tools">
      <AttachmentPicker addFiles={addFiles} disabled={busy}/>
      <span className="composer-divider" aria-hidden="true"/>
      {emoji.button}
      <button type="submit" className="icon-button composer-send" disabled={!ready}
        aria-label={replyTo ? 'Send reply' : 'Send message'} onMouseDown={event => event.preventDefault()}>
        <ArrowUp aria-hidden="true"/>
      </button>
    </div>
    {error && <small role="alert">{error}</small>}
  </form>
}

type AttachmentsProps = {entry:Extract<Notice, {kind:'chat'}>; userId:string}

export const RelayAttachments = memo(function RelayAttachments({entry, userId}:AttachmentsProps) {
  const {userId:recipient, senderId, attachments} = entry
  const group = useRef<HTMLDivElement>(null)
  const [files, setFiles] = useState<(File | undefined)[]>()
  // Opening a long conversation should not read its whole attachment history.
  useEffect(() => {
    let active = true
    const node = group.current!
    // Measure within the scrolling thread, independent of the pane sliding in.
    // One delivery can contain both the hidden and visible positions.
    const observer = new IntersectionObserver(rows => {
      if (!active || !rows.some(row => row.isIntersecting)) return
      observer.disconnect()
      filesFor(userId, {userId:recipient, senderId, attachments}).then(
        items => { if (active) setFiles(items) },
        () => { if (active) setFiles([]) },
      )
    }, {root:node.closest('.thread-log'), rootMargin:'160px 0px'})
    observer.observe(node)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [userId, recipient, senderId, attachments])

  return <div className="draft-files relay-sent-files overlay-scroll" role="group"
    ref={group} aria-label="Message attachments" aria-busy={!files}>
    {files && entry.attachments?.map((id, index) => {
      const file = files[index]
      return file ? <DraftAttachment key={id} file={file} rasterOnly/> : <small key={id}>Attachment unavailable</small>
    })}
  </div>
})
