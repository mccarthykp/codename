import { Button, TextArea, IconButton } from '../../design/controls'
import { Ellipsis, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Message } from '../../core'
import { Dialog, DialogActions } from '../../design/Dialog'
import { Feedback, messageOf } from '../../management/shared'
import { ActionsMenu } from '../../shell/ActionsMenu'
import { OverlayPresence } from '../../shell/OverlayPresence'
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
    close={() => { if (!busy) close() }}
    description={editing ? undefined : 'This removes your message and its attachments for everyone. Replies and existing reactions will stay in the thread.'}>
    <form onSubmit={submit} className="ui-form relay-change">
      {editing && <TextArea aria-label="Message text" rows={5} maxLength={8000} value={text}
        data-initial-focus disabled={busy} onChange={event => setText(event.target.value)}/>}
      <Feedback error={error}/>
      <DialogActions>
        <Button variant="outline" type="button" disabled={busy} onClick={close}>Cancel</Button>
        <Button variant={editing ? 'primary' : 'destructive'} type="submit" disabled={disabled}>
          {editing ? 'Save changes' : 'Delete message'}
        </Button>
      </DialogActions>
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
    <IconButton icon={Ellipsis} ref={anchor} label="Message actions"
      aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(open => !open)}/>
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
