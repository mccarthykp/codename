import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { ChevronsUpDown, LogOut, Settings, Users } from 'lucide-react'
import { useTouchPress } from '../design/useTouchPress'
import { workspaceUsers, type State, type User } from '../core'
import { leaveDemo } from '../demoSession'
import { prepareSettings } from './SettingsOverlay'
import { useShortcut } from './KeyBindings'
import { usePresence } from './Presence'
import { AvatarContent, initials, UserAvatar } from './UserAvatar'
import { OverlayPresence, useOverlayFade } from './OverlayPresence'
import { followPopupAnchor } from './popupAnchor'
import { compareNames } from './compareNames'

type AccountMenuProps = {
  user: User
  state: Pick<State, 'users' | 'grants'>
  available: boolean
  openSettings: () => void
  choose: (user: User) => void
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
  const index = items.indexOf(event.target as HTMLButtonElement)
  let next: number
  switch (event.key) {
    case 'Home': next = 0; break
    case 'End': next = items.length - 1; break
    case 'ArrowDown': next = (index + 1) % items.length; break
    case 'ArrowUp': next = (index + items.length - 1) % items.length; break
    default: return
  }
  event.preventDefault()
  items[next]?.focus()
}

function UserMenu({user, state, choose, anchor, engaged, enter, leave}: Pick<AccountMenuProps, 'user' | 'state' | 'choose'> & {
  anchor: RefObject<HTMLButtonElement>
  engaged: boolean
  enter: () => void
  leave: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const visible = useOverlayFade(menu)
  useLayoutEffect(() => {
    if (!visible) return
    const node = menu.current!
    const button = anchor.current!
    const parent = button.closest('.account-menu')!
    return followPopupAnchor(node, button, (row, {left, top, width, height, gap}) => {
      const box = parent.getBoundingClientRect()
      const right = Math.min(box.right, left + width)
      const room = left + width - box.right - gap
      const beside = room >= node.offsetWidth
      // Stack above the menu on phones. On short screens leave the switch
      // control exposed so a second tap can dismiss even a very long list.
      const above = box.top - gap - top >= 2 * row.height ? box.top : row.top
      const bottom = Math.min(top + height, beside ? box.bottom : above - gap)
      node.style.left = beside ? box.right + gap + 'px' : 'auto'
      node.style.right = beside ? 'auto' : window.innerWidth - right + 'px'
      node.style.bottom = window.innerHeight - bottom + 'px'
      node.style.maxWidth = (beside ? room : right - left) + 'px'
      node.style.maxHeight = Math.max(0, bottom - top) + 'px'
    })
  }, [visible, anchor])
  useLayoutEffect(() => {
    if (visible && engaged) menu.current?.querySelector('button')?.focus()
  }, [visible, engaged])

  return <div ref={menu} id="account-users" className="account-users overlay-scroll" role="menu" aria-label="Switch user"
    onPointerEnter={enter} onPointerLeave={leave} onKeyDown={moveFocus}>
    {workspaceUsers(state).sort(compareNames).map(person =>
      <button key={person.id} role="menuitemradio" tabIndex={-1} className="persona-row"
        aria-checked={person.id === user.id} onClick={() => choose(person)}>
        <UserAvatar user={person}/><span><strong>{person.name}</strong><small>{person.title}</small></span>
        {person.id === user.id && <span className="checkmark persona-check" aria-hidden="true"/>}
      </button>)}
  </div>
}

function Menu({menu, close, user, state, choose, openSettings}: Omit<AccountMenuProps, 'available'> & {
  menu: RefObject<HTMLDivElement>
  close: () => void
}) {
  const preferenceKey = useShortcut('preferences')
  const switcher = useRef<HTMLButtonElement>(null)
  const pendingClose = useRef<number>()
  const [users, setUsers] = useState<'preview' | 'engaged' | null>(null)
  const visible = useOverlayFade(menu)

  function keepOpen() { clearTimeout(pendingClose.current) }
  function preview() {
    keepOpen()
    setUsers(current => current ?? 'preview')
  }
  function leave() {
    // The secondary menu may be to the right or above the hovered row.
    if (users === 'preview') pendingClose.current = window.setTimeout(() => {
      setUsers(current => current === 'preview' ? null : current)
    }, 160)
  }
  function back() {
    switcher.current?.focus({preventScroll:true})
    setUsers(null)
  }
  useEffect(() => () => clearTimeout(pendingClose.current), [])

  return <div ref={menu} className="account-menu" role="menu" aria-label="Account" onKeyDown={event => {
    if (event.key === 'Tab') return close()
    if (event.key === 'Escape' || (users && event.key === 'ArrowLeft')) {
      event.preventDefault()
      event.stopPropagation()
      if (users) back()
      else close()
    }
  }}>
    <div className="overlay-scroll" onKeyDown={moveFocus} onFocus={event => {
      if (!switcher.current?.contains(event.target)) setUsers(null)
    }}>
      <button ref={switcher} role="menuitem" tabIndex={-1} aria-haspopup="menu" aria-expanded={!!users}
        aria-controls={users ? 'account-users' : undefined}
        onPointerEnter={event => { if (event.pointerType === 'mouse') preview() }}
        onPointerLeave={leave} onKeyDown={event => {
          if (event.key !== 'ArrowRight') return
          event.preventDefault()
          setUsers('engaged')
        }} onClick={() => users === 'engaged' ? back() : setUsers('engaged')}>
        <Users aria-hidden="true"/><span className="icon-label">Switch user</span>
        <ChevronsUpDown aria-hidden="true" className="ml-auto"/>
      </button>
      <hr />
      <button role="menuitem" aria-keyshortcuts={preferenceKey} tabIndex={-1}
        onClick={() => { close(); openSettings() }}>
        <Settings aria-hidden="true"/><span className="icon-label">Settings</span>
      </button>
      <hr />
      <button role="menuitem" tabIndex={-1} onClick={leaveDemo}>
        <LogOut aria-hidden="true" className="-scale-x-100"/><span className="icon-label">Sign out</span>
      </button>
    </div>
    <OverlayPresence>
      {visible && users && <UserMenu anchor={switcher} user={user} state={state} engaged={users === 'engaged'}
        enter={keepOpen} leave={leave} choose={person => { close(); choose(person) }}/>}
    </OverlayPresence>
  </div>
}

export const AccountMenu = memo(function AccountMenu({available, ...props}: AccountMenuProps) {
  const {user} = props
  const status = usePresence(user)
  const press = useTouchPress()
  const [mode, setMode] = useState<'hover' | 'engaged' | null>(null)
  const open = mode !== null
  const pendingClose = useRef<number>()
  const trigger = useRef<HTMLButtonElement>(null)
  const fromEnd = useRef(false)
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!available) return setMode(null)
    if (mode === 'engaged') {
      const items = menu.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]')
      if (items) items[fromEnd.current ? items.length - 1 : 0]?.focus()
      fromEnd.current = false
    }
  }, [mode, available])

  useEffect(() => {
    if (mode !== 'hover') return
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setMode(null)
    }
    document.addEventListener('keydown', escape)
    return () => {
      clearTimeout(pendingClose.current)
      document.removeEventListener('keydown', escape)
    }
  }, [mode])

  useEffect(() => {
    if (!open) return
    prepareSettings()
    function dismiss(event: Event) {
      const target = event.target as Node
      if (target instanceof Element && target.closest('.notification-card') && !target.closest('.notification-action')) return
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setMode(null)
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  function close() {
    setMode(null)
    trigger.current?.focus({preventScroll: true})
  }

  return <div className="account-control"
    onPointerEnter={event => {
      clearTimeout(pendingClose.current)
      if (available && event.pointerType === 'mouse' && window.matchMedia('(min-width:761px)').matches) {
        setMode(current => current ?? 'hover')
      }
    }}
    onPointerLeave={() => {
      // Allow the pointer to cross the inset between the avatar and the floating menu.
      if (mode === 'hover') pendingClose.current = window.setTimeout(() => setMode(null), 160)
    }}>
    <button ref={trigger} {...press} type="button" className={'rail-profile avatar avatar-'+user.role}
      data-presence={status} aria-label={'Settings, currently ' + user.name + (user.photo ? '' : ' · ' + initials(user.name))}
      aria-description={user.title + ' · ' + (status === 'available' ? 'Clocked in' : 'Clocked out')}
      aria-haspopup="menu" aria-expanded={open} onClick={() => setMode(mode === 'engaged' ? null : 'engaged')}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        fromEnd.current = event.key === 'ArrowUp'
        setMode('engaged')
      }}>
      <AvatarContent user={user} />
      <svg className="account-ring" aria-hidden="true" focusable="false">
        <circle cx="50%" cy="50%"/>
      </svg>
    </button>
    <OverlayPresence>
      {open && <Menu {...props} menu={menu} close={close}/>}
    </OverlayPresence>
  </div>
})
