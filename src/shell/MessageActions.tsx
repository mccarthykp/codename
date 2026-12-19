import { Ellipsis, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Message } from '../core'
import { Dialog, Feedback, messageOf } from '../management/shared'
import { ActionsMenu } from './ActionsMenu'
import { OverlayPresence } from './OverlayPresence'
import { changeChat } from './relayClient'

type Chat = Extract<Message,{kind:'chat'}>
type Action = 'edit' | 'delete'

function MessageChange({userId, entry, action, close}: {
  userId:string; entry:Chat; action:Action; close:() => void
}) {
  const editing = action === 'edit'
  const [text,setText] = useState(entry.message)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const disabled = busy || editing && (!text.trim() || text.trim() === entry.message)

  async function submit(event:FormEvent) {
    event.preventDefault()
    if (disabled) return
    setBusy(true)
    try {
      await changeChat(userId,entry,action,editing ? text.trim() : undefined)
      close()
    } catch (cause) {
      setBusy(false)
      setError(messageOf(cause))
    }
  }

  return createPortal(<Dialog confirmation title={editing ? 'Edit message' : 'Delete message?'}
    close={() => { if (!busy) close() }}>
    <form onSubmit={submit} className="mg-form relay-change">
      {editing ? <textarea aria-label="Message text" rows={5} maxLength={8000} value={text}
        autoFocus disabled={busy} onChange={event => setText(event.target.value)}/> :
        <p className="mg-description">This removes your message and its attachments for everyone. Replies and existing reactions will stay in the thread.</p>}
      <Feedback error={error}/>
      <div className="mg-actions">
        <button className="mg-btn" type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className={editing ? 'mg-btn primary' : 'mg-btn danger'} type="submit" disabled={disabled}>
          {editing ? 'Save changes' : 'Delete message'}
        </button>
      </div>
    </form>
  </Dialog>,document.body)
}

export function MessageActions({userId, entry}: {userId:string; entry:Chat}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [menu,setMenu] = useState(false)
  const [action,setAction] = useState<Action>()
  function choose(value:Action) {
    anchor.current?.focus({preventScroll:true})
    setMenu(false)
    setAction(value)
  }

  return <>
    <button ref={anchor} className="icon-button" type="button" aria-label="Message actions"
      aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(open => !open)}>
      <Ellipsis aria-hidden="true"/>
    </button>
    <OverlayPresence>
      {menu && <ActionsMenu label="Message actions" anchor={anchor.current!} close={setMenu}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose('edit')}><Pencil/>Edit message</button>
        <button type="button" role="menuitem" tabIndex={-1} className="text-danger" onClick={() => choose('delete')}><Trash2/>Delete message</button>
      </ActionsMenu>}
    </OverlayPresence>
    <OverlayPresence>
      {action && <MessageChange userId={userId} action={action} entry={entry} close={() => setAction(undefined)}/>}
    </OverlayPresence>
  </>
}
