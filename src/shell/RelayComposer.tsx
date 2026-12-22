import { isComposingKey } from '../design/keyboard'
import { IconButton } from '../design/controls'
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { ArrowUp, Reply, X } from 'lucide-react'
import type { Conversation, Notice } from '../core'
import { filesFor, sendChat } from './relayClient'
import { validateRelayFiles } from '../core/relayFiles'
import type { RelayDraft, relayDrafts } from './relayDrafts'
import { AttachmentPicker, useAttachmentDrop } from './AttachmentPicker'
import { DraftAttachment } from './DraftAttachment'
import { useEmoji } from './Emoji'
import { Disclosure } from './OverlayPresence'
import './relayComposer.css'

interface Props {
  row: Conversation
  userId: string
  drafts: ReturnType<typeof relayDrafts>
  autoConvert: boolean
  reply?: {id:string; parent:string; author:string}
  cancel: () => void
}

export function RelayComposer(props: Props) {
  return <div className="relay-composer">
    <Disclosure open={!!props.reply} animateInitial={false}>
      <div className="reply-target">
        <Reply size={14} aria-hidden="true"/>
        <span>Reply to {props.reply?.author}</span>
        <IconButton icon={X} label="Cancel reply" onClick={props.cancel}/>
      </div>
    </Disclosure>
    <DraftForm key={props.reply?.id ?? ''} {...props}/>
  </div>
}

function DraftForm({row, userId, drafts, autoConvert, reply, cancel}: Props) {
  const input = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLFormElement>(null)
  // A reply belongs to the selected message, even when two messages
  // share a parent. Changing the target drops its text and files together.
  const [editor] = useState(() => reply ? drafts.createReply() : drafts.get(row.id))
  const draft = useSyncExternalStore(editor.subscribe, editor.read)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const {value, files, loading} = draft
  const ready = !busy && !loading && (!!value.trim() || files.length > 0)

  const update = useCallback((patch:Partial<RelayDraft>) => {
    editor.update(patch)
    setError('')
  }, [editor])

  const change = useCallback((value:string) => update({value}), [update])
  const emoji = useEmoji({userId, input, value, change, autoConvert, disabled:busy})
  const addFiles = useCallback((items:File[]) => {
    if (!items.length || editor.read().loading) return
    const next = [...editor.read().files, ...items.map(file => ({id:crypto.randomUUID(), file}))]
    try {
      validateRelayFiles(next)
      update({files:next})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add files.')
    }
  }, [editor, update])

  useAttachmentDrop(card, '.thread', {addFiles, disabled:busy || !!loading})

  async function send(event:FormEvent) {
    event.preventDefault()
    if (!ready) return
    setBusy(true)
    setError('')
    try {
      await sendChat(userId, row.id, value, files, reply?.parent)
      editor.sent(draft)
      input.current?.blur()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send message.')
    } finally {
      setBusy(false)
    }
  }

  const target = reply ? 'Reply to ' + reply.author : 'Message ' + (row.groupName ?? row.contact?.name)
  return <form className="composer-card" ref={card} onSubmit={send}
    aria-label={reply ? 'Thread reply' : 'Chat input'} aria-busy={busy || !!loading}>
    {!!files.length && <div className="draft-files overlay-scroll" role="group" aria-label="Attachments">
      {files.map(({id, file}) => <DraftAttachment key={id} file={file} disabled={busy} rasterOnly
        remove={() => update({files:files.filter(item => item.id !== id)})}/>)}
    </div>}
    <div className="composer-draft">
      <textarea ref={input} value={value} enterKeyHint="send" rows={2} maxLength={8000} readOnly={busy}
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
          if (event.defaultPrevented || isComposingKey(event.nativeEvent)) return
          if (event.key === 'Escape' && reply) {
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
      <AttachmentPicker addFiles={addFiles} disabled={busy || !!loading}/>
      <span className="composer-divider" aria-hidden="true"/>
      {emoji.button}
      <IconButton icon={ArrowUp} type="submit" className="composer-send" disabled={!ready}
        label={reply ? 'Send reply' : 'Send message'} onMouseDown={event => event.preventDefault()}/>
    </div>
    {(error || draft.warning) && <small role="alert">{error || draft.warning}</small>}
  </form>
}

type AttachmentsProps = {entry:Extract<Notice, {kind:'chat'}>; userId:string}

export const RelayAttachments = memo(function RelayAttachments({entry, userId}:AttachmentsProps) {
  const {id, userId:recipient, senderId, attachments} = entry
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
      filesFor(userId, {id, userId:recipient, senderId, attachments}).then(
        items => { if (active) setFiles(items) },
        () => { if (active) setFiles([]) },
      )
    }, {root:node.closest('.thread-log'), rootMargin:'160px 0px'})
    observer.observe(node)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [id, userId, recipient, senderId, attachments])

  return <div className="draft-files relay-sent-files overlay-scroll" role="group"
    ref={group} aria-label="Message attachments" aria-busy={!files}>
    {files && entry.attachments?.map((id, index) => {
      const file = files[index]
      return file ? <DraftAttachment key={id} file={file} rasterOnly/> : <small key={id}>Attachment unavailable</small>
    })}
  </div>
})
