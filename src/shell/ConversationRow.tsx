import {useEffect, useRef, useState, type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {Bell, BellOff, CheckCheck, ChevronDown, MessageCircleMore, Pin, PinOff, Trash2} from 'lucide-react'
import {Button, IconButton} from '../design/controls'
import {Dialog, DialogActions} from '../design/Dialog'
import {ActionsMenu} from './ActionsMenu'
import {OverlayPresence} from './OverlayPresence'
import type {ThreadAction, ThreadFlags} from './threadSettings'

export function ConversationRow({mobile, name, current, flags, unread, children, open, change}:{
  mobile:boolean; name:string; current:boolean; flags?:ThreadFlags; unread:number; children:ReactNode
  open:()=>void; change:(action:ThreadAction)=>Promise<void>
}) {
  const contact = useRef<HTMLButtonElement>(null)
  const caret = useRef<HTMLButtonElement>(null)
  const hold = useRef<{x:number; y:number; timer:number}>()
  const held = useRef(false)
  const [menu,setMenu] = useState(false)
  const [confirm,setConfirm] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const anchor = mobile ? contact : caret
  function cancel() {
    clearTimeout(hold.current?.timer)
    hold.current = undefined
  }
  useEffect(() => cancel, [])
  async function choose(action:ThreadAction) {
    if (busy) return
    setError('')
    if (!confirm) {
      anchor.current?.focus({preventScroll:true})
      setMenu(false)
    }
    if (action === 'delete' && !confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    try {
      await change(action)
      setConfirm(false)
    } catch {
      setError('Could not save this change. Please try again.')
    } finally { setBusy(false) }
  }
  return <article className="conversation-row" data-read={!unread} data-menu={menu}>
    <button type="button" className="message-contact" ref={contact} aria-current={current}
      aria-haspopup={mobile ? 'menu' : undefined} aria-expanded={mobile ? menu : undefined}
      onPointerDown={event => {
        held.current = false
        cancel()
        if (!event.isPrimary || event.pointerType === 'mouse') return
        hold.current = {x:event.clientX, y:event.clientY, timer:window.setTimeout(() => {
          held.current = true
          hold.current = undefined
          setMenu(true)
        },420)}
      }}
      onPointerMove={event => {
        const start = hold.current
        if (start && Math.hypot(event.clientX-start.x,event.clientY-start.y) > 10) cancel()
      }}
      onPointerLeave={cancel} onPointerUp={cancel} onPointerCancel={cancel}
      onContextMenu={event => {
        event.preventDefault()
        cancel()
        held.current = true
        setMenu(true)
      }}
      onKeyDown={event => {
        if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10' || mobile && event.key === 'ArrowDown') {
          event.preventDefault()
          setMenu(true)
        }
      }}
      onClick={event => {
        if (held.current && event.detail) { held.current = false; return }
        open()
      }}>
      {children}
    </button>
    {!mobile && <IconButton ref={caret} label={'Conversation actions for ' + name} icon={ChevronDown}
      className="conversation-caret" aria-haspopup="menu" aria-expanded={menu}
      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setMenu(true) } }}
      onClick={() => setMenu(!menu)}/>}
    <OverlayPresence>
      {menu && anchor.current && <ActionsMenu anchor={anchor.current} label={'Conversation actions for ' + name} close={setMenu}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(unread ? 'read' : 'unread')}>
          {unread ? <CheckCheck/> : <MessageCircleMore/>}{unread ? 'Mark as read' : 'Mark as unread'}
        </button>
        <button type="button" role="menuitem" tabIndex={-1} className="text-danger" onClick={() => choose('delete')}>
          <Trash2/>Delete
        </button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(flags?.pinned ? 'unpin' : 'pin')}>
          {flags?.pinned ? <PinOff/> : <Pin/>}{flags?.pinned ? 'Unpin' : 'Pin'}
        </button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(flags?.muted ? 'unmute' : 'mute')}>
          {flags?.muted ? <Bell/> : <BellOff/>}{flags?.muted ? 'Unmute' : 'Mute'}
        </button>
      </ActionsMenu>}
    </OverlayPresence>
    <OverlayPresence>
      {confirm && createPortal(<Dialog confirmation title="Delete conversation?" close={() => { if (!busy) setConfirm(false) }}
        description={'Remove your Relay history with ' + name + ' and the saved chat draft on this device? Other members keep their history. New messages will bring the conversation back.'}>
        <div className="ui-form relay-change">
          {error && <p role="alert">{error}</p>}
          <DialogActions>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => choose('delete')}>Delete</Button>
          </DialogActions>
        </div>
      </Dialog>,document.body)}
    </OverlayPresence>
    {error && !confirm && <small role="alert">{error}</small>}
  </article>
}
