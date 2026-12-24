import {useRef, useState, type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {Bell, BellOff, CheckCheck, ChevronDown, LogOut, MessageCircleMore, Pin, PinOff, Trash2} from 'lucide-react'
import {canLeaveGroup, type Conversation} from '../../core'
import {Button, IconButton} from '../../design/controls'
import {Dialog, DialogActions} from '../../design/Dialog'
import {ActionsMenu} from '../../shell/ActionsMenu'
import {useButtonHold} from '../../shell/useButtonHold'
import {GroupDialog} from './ConversationTools'
import {OverlayPresence} from '../../shell/OverlayPresence'
import type {ThreadAction, ThreadFlags} from './threadSettings'

export function ConversationRow({mobile, name, current, flags, row, userId, unread, children, open, change}:{
  mobile:boolean; name:string; current:boolean; flags?:ThreadFlags; row:Conversation; userId:string; unread:number; children:ReactNode
  open:()=>void; change:(action:ThreadAction)=>Promise<void>
}) {
  const {left} = row
  const contact = useRef<HTMLButtonElement>(null)
  const caret = useRef<HTMLButtonElement>(null)
  const [menu,setMenu] = useState(false)
  const [confirm,setConfirm] = useState<'delete'|'leave'>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const anchor = mobile ? contact : caret
  const press = useButtonHold(open, () => setMenu(true))
  async function choose(action:ThreadAction|'leave') {
    if (busy) return
    setError('')
    if (!confirm) {
      anchor.current?.focus({preventScroll:true})
      setMenu(false)
    }
    if (action === 'leave' || action === 'delete' && !confirm) {
      setConfirm(action)
      return
    }
    setBusy(true)
    try {
      await change(action)
      setConfirm(undefined)
    } catch {
      setError('Could not save this change. Please try again.')
    } finally { setBusy(false) }
  }
  return <article className="conversation-row" data-read={!unread} data-menu={menu}>
    <button type="button" className="message-contact" ref={contact} aria-current={current}
      aria-haspopup={mobile ? 'menu' : undefined} aria-expanded={mobile ? menu : undefined}
      {...press}
      onKeyDown={event => {
        if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10' || mobile && event.key === 'ArrowDown') {
          event.preventDefault()
          setMenu(true)
        }
      }}>
      {children}
    </button>
    {!mobile && <IconButton ref={caret} label={'Conversation actions for ' + name} icon={ChevronDown}
      className="conversation-caret" aria-haspopup="menu" aria-expanded={menu}
      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setMenu(true) } }}
      onClick={() => setMenu(!menu)}/>}
    <OverlayPresence>
      {menu && anchor.current && <ActionsMenu anchor={anchor.current} label={'Conversation actions for ' + name} close={setMenu}>
        {!left && <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(unread ? 'read' : 'unread')}>
          {unread ? <CheckCheck/> : <MessageCircleMore/>}{unread ? 'Mark as read' : 'Mark as unread'}
        </button>}
        <button type="button" role="menuitem" tabIndex={-1} className="text-danger" onClick={() => choose('delete')}>
          <Trash2/>Delete
        </button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(flags?.pinned ? 'unpin' : 'pin')}>
          {flags?.pinned ? <PinOff/> : <Pin/>}{flags?.pinned ? 'Unpin' : 'Pin'}
        </button>
        {!left && <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(flags?.muted ? 'unmute' : 'mute')}>
          {flags?.muted ? <Bell/> : <BellOff/>}{flags?.muted ? 'Unmute' : 'Mute'}
        </button>}
        {canLeaveGroup(row) && <button type="button" role="menuitem" tabIndex={-1} className="text-danger" onClick={() => choose('leave')}>
          <LogOut/>Leave group
        </button>}
      </ActionsMenu>}
    </OverlayPresence>
    <OverlayPresence>
      {confirm === 'leave' && <GroupDialog row={row} userId={userId} change={{action:'leave'}} close={() => setConfirm(undefined)}/>}
    </OverlayPresence>
    <OverlayPresence>
      {confirm === 'delete' && createPortal(<Dialog confirmation title="Delete conversation?" close={() => { if (!busy) setConfirm(undefined) }}
        description={'Remove your Relay history with ' + name + ' and the saved chat draft on this device? Other members keep their history.' +
          (left ? '' : ' New messages will bring the conversation back.')}>
        <div className="ui-form relay-change">
          {error && <p role="alert">{error}</p>}
          <DialogActions>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => choose('delete')}>Delete</Button>
          </DialogActions>
        </div>
      </Dialog>,document.body)}
    </OverlayPresence>
    {error && !confirm && <small role="alert">{error}</small>}
  </article>
}
