import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTouchPress } from '../design/useTouchPress'
import type { User } from '../core'
import { leaveDemo } from '../demoSession'
import { prepareSettings } from './SettingsOverlay'
import { useShortcut } from './KeyBindings'
import { usePresence } from './Presence'
import { AvatarContent, initials } from './UserAvatar'
import { OverlayPresence, useOverlayFade } from './OverlayPresence'
import type { ReactNode, RefObject } from 'react'

function Menu({menu, navigate, children}: {
  menu: RefObject<HTMLDivElement>
  navigate: (event: KeyboardEvent<HTMLDivElement>) => void
  children: ReactNode
}) {
  useOverlayFade(menu)
  return <div ref={menu} className="account-menu" role="menu" aria-label="Account" onKeyDown={navigate}>
    <div className="overlay-scroll">{children}</div>
  </div>
}

type AccountMenuProps = {
  user: User
  available: boolean
  admin: boolean
  openSettings: (page: 'General' | 'Users') => void
}

export const AccountMenu = memo(function AccountMenu({user, admin, available, openSettings}: AccountMenuProps) {
  const preferenceKey = useShortcut('preferences')
  const status = usePresence(user)
  const press = useTouchPress()
  const [mode, setMode] = useState<'hover' | 'engaged' | null>(null)
  const open = mode !== null
  const pendingClose = useRef<number>()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!available) return setMode(null)
    if (mode === 'engaged') menu.current?.querySelector('button')?.focus({preventScroll:true})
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

  function select(page: 'General' | 'Users') {
    close()
    openSettings(page)
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') return close()
    if (event.key === 'Escape') {
      event.stopPropagation()
      return close()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = Array.from(event.currentTarget.querySelectorAll('button'))
    const offset = event.key === 'ArrowDown' ? 1 : -1
    items[(items.indexOf(event.target as HTMLButtonElement) + offset + items.length) % items.length].focus()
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
      aria-haspopup="menu" aria-expanded={open} onClick={() => setMode(mode === 'engaged' ? null : 'engaged')}>
      <AvatarContent user={user} />
      <svg className="account-ring" aria-hidden="true" focusable="false">
        <circle cx="50%" cy="50%"/>
      </svg>
    </button>
    <OverlayPresence>
      {open && <Menu menu={menu} navigate={navigate}>
        <button role="menuitem" aria-keyshortcuts={preferenceKey} tabIndex={-1} onClick={() => select('General')}>Preferences…</button>
        {admin && <>
          <hr />
          <button role="menuitem" tabIndex={-1} onClick={() => select('Users')}>Workspace settings</button>
        </>}
        <hr />
        <button role="menuitem" tabIndex={-1} onClick={leaveDemo}>Log out</button>
      </Menu>}
    </OverlayPresence>
  </div>
})
