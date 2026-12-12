import { useLayoutEffect, useRef, useState } from 'react'
import { KeyRound, ArrowLeft, Palette, Search, ShieldCheck, SlidersHorizontal, UserRound, UsersRound, UserRoundCog, X } from 'lucide-react'
import { Delegate, DelegationNotice } from '../management/Delegate'
import { isWorkspaceAdmin, can, findRole, workspaceUsers, type Role, type State, type User } from '../core'
import { Admin, AddUser, Roles, RoleForm } from '../management'
import { canAnimate, play } from './motion'
import { modules } from './modules'
import { SelectControl } from './SelectControl'
import { SettingToggleRow } from './SettingToggleRow'
import type { useTheme } from './useTheme'
import { compareNames } from './compareNames'
import { UserAvatar } from './UserAvatar'
import { useOverlayFade } from './OverlayPresence'
import { useBackdropDismiss } from './useBackdropDismiss'
import { useSidebarPreference } from './useSidebarPreference'

const sections = [
  { title: 'Preferences', tabs: [
    { name: 'General', icon: SlidersHorizontal, keywords: 'default home view compact sidebar navigation' },
    { name: 'Appearance', icon: Palette, keywords: 'theme system light dark' },
  ] },
  { title: 'Workspace settings', admin: true, tabs: [
    { name: 'Users', icon: UserRoundCog, keywords: 'add user permissions access' },
    { name: 'Roles', icon: ShieldCheck, keywords: 'add role custom permissions access' },
  ] },
  { title: 'Account', tabs: [
    { name: 'Delegate', icon: KeyRound, keywords: 'temporary permissions access' },
    { name: 'Profile', icon: UserRound, keywords: 'name role' },
    { name: 'Switch user', icon: UsersRound, keywords: 'demo' },
  ] },
] as const

const homeKey = (id: string) => 'codename.home.' + id

export function preferredHome(id: string) {
  try { return localStorage.getItem(homeKey(id)) || '' } catch { return '' }
}

type SettingsProps = {
  initialPage: 'General' | 'Users'
  user: User
  state: State
  theme: ReturnType<typeof useTheme>
  choose: (user: User) => void
  close: () => void
}

function General({user, state}: Pick<SettingsProps, 'user' | 'state'>) {
  const [home, setHome] = useState(() => preferredHome(user.id))
  const [compact, setCompact] = useSidebarPreference(user.id, 'compact')
  const [error, setError] = useState(false)
  const available = modules.filter(item => !item.permission || can(state, user.id, item.permission))
  function saveHome(value: string) {
    try {
      localStorage.setItem(homeKey(user.id), value)
      setHome(value)
      setError(false)
    } catch { setError(true) }
  }

  return <div className="settings-card">
    <div className="setting-toggle-row">
      <div><strong>Default home view</strong><small>Where you start when you open this profile.</small></div>
      <SelectControl aria-label="Default home view" value={available.some(item => item.path === home) ? home : ''}
        onChange={event => saveHome(event.target.value)}>
        <option value="">Role default</option>
        {available.map(item => <option key={item.path} value={item.path}>{item.title}</option>)}
      </SelectControl>
    </div>
    {error && <p role="alert">The browser could not save your home view.</p>}
    <SettingToggleRow title="Compact sidebar" description="Show only the icon rail on desktop."
      checked={compact} onChange={() => setCompact(value => !value)} />
  </div>
}

export function SettingsDialog({initialPage, user, state, theme, choose, close}: SettingsProps) {
  const backdrop = useBackdropDismiss(close)
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>(initialPage)
  const [subpage, setSubpage] = useState<'add' | Role | null>(null)
  const [detail, setDetail] = useState(true)
  const admin = can(state, user.id, 'admin')
  const permanentAdmin = isWorkspaceAdmin(state, user.id)
  const groups = sections.filter(section => !('admin' in section) || admin).map(group => ({
    ...group, tabs: group.tabs.filter(tab => tab.name !== 'Delegate' || permanentAdmin),
  }))
  const section = groups.find(group => group.tabs.some(tab => tab.name === selected))
  const current = section ? selected : 'General'
  const showDelegation = current === 'Profile' || section?.title === 'Workspace settings'
  const creating = subpage === 'add' && (current === 'Users' || current === 'Roles')
  const assignedRole = current === 'Roles' && subpage && subpage !== 'add' ? findRole(state, subpage) : undefined
  const inListDetail = creating || Boolean(assignedRole)
  const title = assignedRole ? `Users assigned to "${assignedRole.name}" role` :
    creating ? (current === 'Roles' ? 'Add role' : 'Add user') : current
  const term = query.trim().toLowerCase()
  const matches = groups.map(group => ({
    title: group.title,
    tabs: group.tabs.filter(tab => [group.title, tab.name, tab.keywords].join(' ').toLowerCase().includes(term)),
  })).filter(group => group.tabs.length)

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    node.focus({preventScroll: true})
    return () => node.close()
  }, [])

  useOverlayFade(dialog)

  useLayoutEffect(() => {
    const node = panel.current!
    node.scrollTop = 0
    if (creating) node.querySelector<HTMLInputElement>('input[name=name]')?.focus({preventScroll: true})
    else if (assignedRole || (detail && window.matchMedia('(max-width: 680px)').matches)) node.focus({preventScroll: true})
    if (canAnimate()) return play(node, 'opacity', '0', '1', .15, 'easeOut')
  }, [title, detail])

  useLayoutEffect(() => {
    if (current === selected) return
    // Expired or revoked access must also discard any open workspace editor.
    setSelected(current)
    setSubpage(null)
    setQuery('')
    panel.current?.focus({preventScroll: true})
  }, [current, selected])

  function open(name: string) {
    setSubpage(null)
    setSelected(name)
    setDetail(true)
    setQuery('')
  }

  function returnToList() {
    setSubpage(null)
    const trigger = assignedRole ? `.mg-role-count[data-role-id="${CSS.escape(assignedRole.id)}"]` : '.mg-add-trigger'
    requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>(trigger)?.focus())
  }

  return <dialog {...backdrop} ref={dialog} className={'settings-dialog' + (detail ? ' show-detail' : '')}
    aria-label="Settings" onCancel={event => { event.preventDefault(); close() }}>
    <button className="icon-button close-button settings-close" aria-label="Close settings" onClick={close}><X /></button>
    <nav className="settings-nav" aria-label="Settings sections">
      <div className="overlay-scroll">
        <div className="settings-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" placeholder="Search…" aria-label="Search settings" value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && matches.length) open(matches[0].tabs[0].name)
            }} />
        </div>
        {matches.map(group => <section key={group.title}>
          <h3>{group.title}</h3>
          {group.tabs.map(({name, icon: Icon}) => <button key={name} className={'nav-link' + (current === name ? ' active' : '')}
            aria-current={current === name ? 'page' : undefined} onClick={() => open(name)}>
            <Icon aria-hidden="true" /><span className="icon-label">{name}</span>
          </button>)}
        </section>)}
        {!matches.length && <p role="status">No settings found</p>}
      </div>
    </nav>
    <button className="settings-back" onClick={inListDetail ? returnToList : () => {
      setDetail(false)
      requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>('.nav-link.active')?.focus())
    }}><ArrowLeft size={16} /><span className="icon-label">{inListDetail ? 'Back to ' + current : 'Settings'}</span></button>
    <div ref={panel} className="settings-panel primary-scroll" tabIndex={-1} role="region" aria-label={title}>
      <div className="settings-content">
        {showDelegation && <DelegationNotice state={state} userId={user.id} profile={current === 'Profile'} />}
        {inListDetail && <button className="settings-back-desktop" onClick={returnToList}>
          <ArrowLeft size={16} aria-hidden="true" /><span className="icon-label">Back to {current}</span>
        </button>}
        <h2>{title}</h2>
        {current === 'General' && <General user={user} state={state} />}
        {current === 'Appearance' && <div className="settings-card">
          <div className="setting-toggle-row">
            <div><strong>Theme</strong><small>Choose the color scheme for this browser.</small></div>
            <SelectControl aria-label="Theme" value={theme.choice ?? 'system'} onChange={event => {
              const value = event.target.value
              theme.change(value === 'light' || value === 'dark' ? value : null)
            }}>
              <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
            </SelectControl>
          </div>
        </div>}
        {admin && current === 'Users' && (creating
          ? <AddUser state={state} actorId={user.id} done={returnToList} />
          : <Admin state={state} userId={user.id} add={() => setSubpage('add')} />)}
        {admin && current === 'Roles' && (creating
          ? <RoleForm actorId={user.id} done={returnToList} />
          : assignedRole
            ? <Admin state={state} userId={user.id} roleId={assignedRole.id} />
            : <Roles state={state} actorId={user.id} add={() => setSubpage('add')} showUsers={setSubpage} />)}
        {permanentAdmin && current === 'Delegate' &&
          <Delegate state={state} actorId={user.id} />}
        {current === 'Profile' && <div className="settings-card">
          <div className="settings-identity"><UserAvatar user={user} /><strong>{user.name}</strong></div>
          {user.email && user.email !== user.name && <div className="setting-toggle-row"><strong>Email</strong><span>{user.email}</span></div>}
          <div className="setting-toggle-row"><strong>Role</strong><span>{user.title}</span></div>
          <div className="setting-toggle-row"><strong>Workspace</strong><span>Demo Workspace</span></div>
        </div>}
        {current === 'Switch user' && workspaceUsers(state).sort(compareNames).map(person =>
          <button key={person.id} className={'persona-row ' + (person.id === user.id ? 'selected' : '')}
            aria-pressed={person.id === user.id} onClick={() => choose(person)}>
            <UserAvatar user={person} /><span><strong>{person.name}</strong><small>{person.title}</small></span>
            {person.id === user.id && <span className="checkmark persona-check" aria-hidden="true" />}
          </button>)}
      </div>
    </div>
  </dialog>
}
