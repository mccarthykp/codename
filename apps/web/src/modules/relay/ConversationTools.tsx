import { chatNameError } from '../../core/relayCommands'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Ellipsis, LogOut, Pencil, Plus, UserPlus, UserMinus, UserRound } from 'lucide-react'
import { canLeaveGroup, type Conversation, type User } from '../../core'
import { Button, IconButton, Input } from '../../design/controls'
import { Dialog, DialogActions } from '../../design/Dialog'
import { ActionsMenu, useActionPanel } from '../../shell/ActionsMenu'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { changeGroup, type GroupChange } from './relayClient'
import { AvatarContent, UserAvatar } from '../../shell/UserAvatar'

type Panel = 'preview' | 'members' | 'add' | 'options'
type GroupAction = {action:'rename'} | {action:'leave'} | {action:'remove'; memberId:string; name:string}
const previewLimit = 3

function MemberList({anchor, preview, close, children, enter, leave}: {
  anchor:HTMLButtonElement; preview:boolean; close:()=>void; children:ReactNode; enter:()=>void; leave:()=>void
}) {
  const {menu, visible} = useActionPanel(anchor,close)
  useLayoutEffect(() => {
    if (!visible) return
    const node = menu.current!
    if (!preview) node.focus({preventScroll:true})
    function escape(event:KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (node.contains(document.activeElement)) anchor.focus({preventScroll:true})
      close()
    }
    document.addEventListener('keydown',escape,true)
    return () => document.removeEventListener('keydown',escape,true)
  }, [anchor,close,menu,preview,visible])
  return createPortal(<div ref={menu} className="message-actions-menu member-list overlay-scroll"
    role="dialog" aria-label="Conversation members" tabIndex={-1}
    onPointerEnter={enter} onPointerLeave={leave}>
    <ul>{children}</ul>
  </div>,document.body)
}

export function GroupDialog({row, userId, change, close}: {
  row:Conversation; userId:string; change:GroupAction; close:()=>void
}) {
  const [name,setName] = useState(row.customName ?? '')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const editing = change.action === 'rename'
  const leaving = change.action === 'leave'
  const validation = editing ? chatNameError(name) : ''
  const title = editing ? 'Edit name' : leaving ? 'Leave conversation?' : 'Remove ' + change.name + '?'
  const description = editing ? 'This name is visible to everyone in the conversation.' :
    (leaving ? 'You’ll keep earlier messages and attachments from ' + row.groupName : change.name + ' will keep earlier messages and attachments') +
    ' but stop receiving new messages and notifications.'
  const disabled = !!validation || editing && row.customName === name.trim()
  // Another member can change the roster during confirmation from either menu.
  useLayoutEffect(() => {
    if (change.action === 'rename' ? !row.active :
      !canLeaveGroup(row) || change.action === 'remove' && !row.participants?.includes(change.memberId)) close()
  }, [row,change,close])
  async function submit() {
    if (busy || disabled) return
    setBusy(true)
    setError('')
    const command:GroupChange = editing ? {action:'rename',message:name.trim()} :
      leaving ? {action:'leave'} : {action:'remove',memberId:change.memberId}
    try {
      await changeGroup(userId,row.id,command)
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the conversation.')
    } finally { setBusy(false) }
  }
  return createPortal(<Dialog title={title} description={description} confirmation={!editing} close={() => { if (!busy) close() }}>
    <form className="ui-form relay-change" onSubmit={event => { event.preventDefault(); void submit() }}>
      {editing && <label>Conversation name
        <Input data-initial-focus autoComplete="off" value={name} disabled={busy} placeholder={row.groupName}
          aria-invalid={!!name && !!validation} onChange={event => { setName(event.target.value); setError('') }}/>
      </label>}
      {name && validation && <p role="alert">{validation}</p>}
      {error && <p role="alert">{error}</p>}
      <DialogActions>
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant={editing ? 'primary' : 'destructive'} busy={busy} disabled={disabled}>
          {editing ? 'Save' : leaving ? 'Leave conversation' : 'Remove'}
        </Button>
      </DialogActions>
    </form>
  </Dialog>,document.body)
}

export function ConversationTools({row,userId,directory,members,ids,search}: {
  row:Conversation; userId:string; directory:User[]; members:ReadonlyMap<string,User>
  ids:string[]; search:ReactNode
}) {
  const avatars = useRef<HTMLButtonElement>(null)
  const options = useRef<HTMLButtonElement>(null)
  const [panel,setPanel] = useState<Panel>()
  const [change,setChange] = useState<GroupAction>()
  const [adding,setAdding] = useState(false)
  const [error,setError] = useState('')
  const close = useCallback(() => setPanel(undefined),[])
  const closeTimer = useRef<number>()
  const keepOpen = () => clearTimeout(closeTimer.current)
  useEffect(() => () => clearTimeout(closeTimer.current),[])
  function leave() {
    // Bridge the gap to the floating list without taking focus on hover.
    if (panel === 'preview') closeTimer.current = window.setTimeout(() => {
      setPanel(current => current === 'preview' ? undefined : current)
    },160)
  }
  const canLeave = canLeaveGroup(row)
  const showingMembers = panel === 'preview' || panel === 'members'
  const choices = useMemo(() => {
    const present = new Set(ids)
    return directory.filter(({id}) => !present.has(id))
  },[directory,ids])
  useLayoutEffect(() => {
    if ((panel === 'add' && (!choices.length || !row.active)) || (panel === 'options' && !canLeave && !row.active)) close()
  },[canLeave,row.active,choices.length,panel,close])
  function confirm(action:GroupAction) {
    const trigger = action.action === 'remove' ? avatars : options
    trigger.current?.focus({preventScroll:true})
    close()
    setChange(action)
  }
  async function add(id:string) {
    if (adding) return
    setAdding(true)
    setError('')
    try {
      await changeGroup(userId,row.id,{action:'add',memberId:id})
      close()
      avatars.current?.focus({preventScroll:true})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this member.')
    } finally { setAdding(false) }
  }
  function trigger(target:'members'|'options') {
    return {
      'aria-expanded':panel === target || target === 'members' && (panel === 'preview' || panel === 'add'),
      onClick:() => { setError(''); setPanel(panel === target ? undefined : target) },
      onKeyDown:(event:ReactKeyboardEvent) => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setError(''); setPanel(target) }
      },
    }
  }
  return <>
    <button type="button" className="member-faces" aria-label="Conversation members" aria-description={ids.length + ' members'}
      aria-haspopup="dialog" ref={avatars} {...trigger('members')}
      onPointerEnter={event => {
        keepOpen()
        if (event.pointerType === 'mouse' && !panel && !change) setPanel('preview')
      }} onPointerLeave={leave}>
      {ids.slice(0,previewLimit).map(id => {
        const user = members.get(id)
        return <span key={id} className={user ? 'avatar avatar-' + user.role : 'avatar'} aria-hidden="true">
          {user ? <AvatarContent user={user}/> : <UserRound/>}
        </span>
      })}
      <span className="avatar member-plus" aria-hidden="true"><Plus/></span>
    </button>
    {search}
    {(row.active || canLeave) && <IconButton ref={options} icon={Ellipsis} label="Conversation options" data-tooltip="left"
      aria-haspopup="menu" {...trigger('options')}/>}
    <OverlayPresence>
      {showingMembers && <MemberList anchor={avatars.current!} preview={panel === 'preview'} close={close}
        enter={keepOpen} leave={leave}>
        {row.active && <li role="presentation" className="add-group-user">
          <button type="button" aria-haspopup="menu" disabled={!choices.length}
            aria-description={!choices.length ? 'All workspace members are already in this group.' : undefined}
            onClick={() => { setError(''); setPanel('add') }}><UserPlus aria-hidden="true"/>Add user</button>
        </li>}
        {ids.map(id => {
          const user = members.get(id)
          const name = user?.name ?? 'Former member'
          return <li key={id}>
            {user ? <UserAvatar user={user}/> : <span className="avatar"><UserRound aria-hidden="true"/></span>}
            <span>{name}</span>
            {canLeave && id !== userId && <IconButton icon={UserMinus} label={'Remove ' + name} data-tooltip="left"
              onClick={() => confirm({action:'remove',memberId:id,name})}/>}
          </li>
        })}
      </MemberList>}
    </OverlayPresence>
    <OverlayPresence>
      {panel === 'add' && row.active && !!choices.length && <ActionsMenu anchor={avatars.current!} label="Add user" close={close}>
        <p className="chat-sharing-note">Shares chat history and attachments.</p>
        {choices.map(person => <button type="button" role="menuitem" key={person.id} tabIndex={-1}
          aria-disabled={adding} onClick={() => void add(person.id)}>{person.name}</button>)}
        {error && <p role="alert" className="chat-sharing-note">{error}</p>}
      </ActionsMenu>}
    </OverlayPresence>
    <OverlayPresence>
      {(row.active || canLeave) && panel === 'options' && <ActionsMenu anchor={options.current!} label="Conversation options" close={close}>
        {row.active && <button type="button" role="menuitem" tabIndex={-1} onClick={() => confirm({action:'rename'})}>
          <Pencil aria-hidden="true"/>Edit name
        </button>}
        {canLeave && <button type="button" role="menuitem" tabIndex={-1} className="text-danger" onClick={() => confirm({action:'leave'})}>
          <LogOut aria-hidden="true"/>Leave conversation
        </button>}
      </ActionsMenu>}
    </OverlayPresence>
    <OverlayPresence>
      {change && <GroupDialog row={row} userId={userId} change={change} close={() => setChange(undefined)}/>}
    </OverlayPresence>
  </>
}
