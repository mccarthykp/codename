import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { User } from '../core'
import { leaveDemo } from '../demoSession'
import { useShortcut } from './KeyBindings'
import { AvatarContent } from './UserAvatar'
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
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    if (!available) return setOpen(false)
    const node = menu.current!
    node.querySelector('button')?.focus({preventScroll: true})
  }, [open, available])

  useEffect(() => {
    if (!open) return
    function dismiss(event: Event) {
      const target = event.target as Node
      if (target instanceof Element && target.closest('.notification-card') && !target.closest('.notification-action')) return
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  function close() {
    setOpen(false)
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

  return <>
    <button ref={trigger} type="button" className={'rail-profile avatar avatar-'+user.role}
      data-tooltip={open ? undefined : 'right'} data-tooltip-label={user.name+' · '+user.title} aria-label={'Settings, currently '+user.name}
      aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
      <AvatarContent user={user} />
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
  </>
})
