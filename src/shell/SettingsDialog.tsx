import { useLayoutEffect, useRef, useState } from 'react'
import { Cpu, Paintbrush, Keyboard, KeyRound, LockKeyhole, ArrowLeft, ChevronLeft, PanelLeft, Palette, Search, ShieldCheck, SlidersHorizontal, UserRound, UsersRound, UserRoundCog, X } from 'lucide-react'
import { AgentSettings } from '../management/AgentSettings'
import { Delegate, DelegationNotice } from '../management/Delegate'
import { repository, normalizeHex, workspaceAccents, type WorkspaceAccent, isWorkspaceAdmin, can, findRole, workspaceUsers, type Role, type State, type User } from '../core'
import { Admin, AddUser, Roles, RoleForm } from '../management'
import { KeyBindings, type useKeyBindings } from './KeyBindings'
import { canOpenModule, modules } from './modules'
import { SelectControl } from './SelectControl'
import type { useTheme } from './useTheme'
import { compareNames } from './compareNames'
import { UserAvatar } from './UserAvatar'
import { Profile, SecurityAccess } from './AccountSettings'
import { useOverlayFade } from './OverlayPresence'
import { useBackdropDismiss } from './useBackdropDismiss'

const sections = [
  { title: 'Preferences', tabs: [
    { name: 'General', icon: SlidersHorizontal, keywords: 'default home view' },
    { name: 'Appearance', icon: Palette, keywords: 'theme system light dark' },
    { name: 'Key bindings', icon: Keyboard, keywords: 'keyboard shortcuts hotkeys keybinds' },
  ] },
  { title: 'Workspace settings', admin: true, tabs: [
    { name: 'Users', icon: UserRoundCog, keywords: 'add user permissions access' },
    { name: 'Roles', icon: ShieldCheck, keywords: 'add role custom permissions access' },
    { name: 'Agent models', icon: Cpu, keywords: 'codename workspace model provider connection openai chatgpt anthropic claude local server' },
    { name: 'Branding', icon: Paintbrush, keywords: 'workspace accent color colour' },
  ] },
  { title: 'Account', tabs: [
    { name: 'Delegate', icon: KeyRound, keywords: 'temporary permissions access' },
    { name: 'Profile', icon: UserRound, keywords: 'name role photo avatar email phone number' },
    { name: 'Security & access', icon: LockKeyhole, keywords: 'sessions devices passkeys' },
    { name: 'Switch user', icon: UsersRound, keywords: 'demo' },
  ] },
] as const

const homeKey = (id: string) => 'codename.home.' + id

export function preferredHome(id: string) {
  try { return localStorage.getItem(homeKey(id)) || '' } catch { return '' }
}

type SettingsProps = {
  shortcuts: ReturnType<typeof useKeyBindings>
  mobile: boolean
  initialPage: 'General' | 'Users' | 'Profile'
  user: User
  state: State
  theme: ReturnType<typeof useTheme>
  choose: (user: User) => void
  close: () => void
}

function General({user, state}: Pick<SettingsProps, 'user' | 'state'>) {
  const [home, setHome] = useState(() => preferredHome(user.id))
  const [error, setError] = useState(false)
  const available = modules.filter(item => canOpenModule(state, user.id, item))
  function saveHome(value: string) {
    try {
      localStorage.setItem(homeKey(user.id), value)
      setHome(value)
      setError(false)
    } catch { setError(true) }
  }

  return <div className="settings-card preferences-card">
    <div className="setting-toggle-row">
      <div><strong>Default home view</strong><small>Where you start when you open this profile.</small></div>
      <SelectControl aria-label="Default home view" value={available.some(item => item.path === home) ? home : ''}
        onChange={event => saveHome(event.target.value)}>
        <option value="">Role default</option>
        {available.map(item => <option key={item.path} value={item.path}>{item.title}</option>)}
      </SelectControl>
    </div>
    {error && <p role="alert">The browser could not save your home view.</p>}
  </div>
}

function Branding({user, state}: Pick<SettingsProps, 'user' | 'state'>) {
  const [error, setError] = useState('')
  const saved = normalizeHex(state.accent)
  const [draft, setDraft] = useState<string | null>(null)
  const input = draft ?? saved ?? ''
  const hex = normalizeHex(input)
  const [invalid, setInvalid] = useState(false)

  async function select(accent: WorkspaceAccent) {
    setError('')
    setInvalid(false)
    try {
      await repository.execute(user.id, {type: 'setWorkspaceAccent', accent})
      setDraft(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the workspace accent.')
    }
  }

  return <div className="settings-card branding-card">
    <fieldset aria-describedby="accent-help">
      <legend>Workspace accent color</legend>
      <p id="accent-help">Applies to everyone in this workspace. Each person keeps their light or dark theme.</p>
      <div className="accent-options">
        {workspaceAccents.map(color => <label key={color}>
          <input type="radio" name="workspace-accent" value={color} checked={state.accent === color}
            onChange={() => void select(color)} />
          <span className="accent-swatch" data-workspace-accent={color} aria-hidden="true" />
          {color}
          {state.accent === color && <span className="checkmark" aria-hidden="true" />}
        </label>)}
      </div>
    </fieldset>
    <form className="custom-accent" onSubmit={event => {
      event.preventDefault()
      if (!hex) { setInvalid(true); return }
      void select(hex)
    }}>
      <label htmlFor="accent-hex">Custom accent color</label>
      <p id="accent-format">Enter a hex code. Shades adjust automatically for light and dark mode.</p>
      <div className="accent-editor">
        <div className="accent-input">
          <span className="accent-swatch" aria-hidden="true" style={{backgroundColor: hex ?? 'var(--subtle)'}} />
          <input id="accent-hex" placeholder="#1A73E8" autoComplete="off" spellCheck={false}
            aria-invalid={invalid} aria-describedby={invalid ? 'accent-error' : 'accent-format'}
            value={input} onChange={event => {
              setDraft(event.target.value)
              setInvalid(false)
              setError('')
            }} />
        </div>
        <button className="mg-btn primary" disabled={Boolean(hex && saved === hex)}>
          {hex && saved === hex ? 'Applied' : 'Apply'}
        </button>
      </div>
      {invalid && <p role="alert" id="accent-error">Use 3 or 6 hex digits, for example #09F or #1A73E8.</p>}
    </form>
    {error && <p role="alert">{error}</p>}
  </div>
}

export function SettingsDialog({shortcuts, mobile, initialPage, user, state, theme, choose, close}: SettingsProps) {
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
    ...group, tabs: group.tabs.filter(tab =>
      (permanentAdmin || !['Delegate', 'Branding', 'Agent models'].includes(tab.name)) && (tab.name !== 'Key bindings' || !mobile)),
  }))
  const section = groups.find(group => group.tabs.some(tab => tab.name === selected))
  const current = section ? selected : 'General'
  const showDelegation = current === 'Profile' || section?.title === 'Workspace settings'
  const creating = subpage === 'add' && (current === 'Users' || current === 'Roles')
  const assignedRole = current === 'Roles' && subpage && subpage !== 'add' ? findRole(state, subpage) : undefined
  const inListDetail = creating || Boolean(assignedRole)
  const backToList = detail && inListDetail
  const toolbarTitle = !detail ? 'Settings' : inListDetail ? current : section?.title ?? 'Preferences'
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
    else if (assignedRole || (detail && mobile)) node.focus({preventScroll: true})
  }, [title, detail, mobile])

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

  function showSections() {
    setDetail(false)
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>('.nav-link.active')?.focus())
  }

  function returnToList() {
    setSubpage(null)
    const trigger = assignedRole ? `.mg-role-count[data-role-id="${CSS.escape(assignedRole.id)}"]` : '.mg-add-trigger'
    requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>(trigger)?.focus())
  }

  return <dialog {...backdrop} ref={dialog} className={'settings-dialog' + (detail ? ' show-detail' : '')}
    aria-label="Settings" onCancel={event => { event.preventDefault(); close() }}>
    {mobile ? <header className="settings-toolbar">
      {detail && <button className="icon-button" aria-label="Settings" aria-controls="settings-sections" onClick={showSections}>
        <PanelLeft aria-hidden="true" />
      </button>}
      <button className="settings-back" aria-label={backToList ? 'Back to ' + current : 'Back to workspace'}
        onClick={backToList ? returnToList : close}>
        <ChevronLeft size={18} aria-hidden="true" />
        <span className="icon-label">{toolbarTitle}</span>
      </button>
    </header> : <button className="icon-button close-button settings-close" aria-label="Close settings" onClick={close}><X /></button>}
    <nav id="settings-sections" className="settings-nav" aria-label="Settings sections">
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
    <div ref={panel} className="settings-panel primary-scroll" tabIndex={-1} role="region" aria-label={title}>
      <div className="settings-content">
        {showDelegation && <DelegationNotice mobile={mobile} state={state} userId={user.id} profile={current === 'Profile'} />}
        {!mobile && inListDetail && <button className="settings-back-desktop" onClick={returnToList}>
          <ArrowLeft size={16} aria-hidden="true" /><span className="icon-label">Back to {current}</span>
        </button>}
        <h2>{title}</h2>
        {current === 'General' && <General user={user} state={state} />}
        {current === 'Key bindings' && <KeyBindings {...shortcuts} />}
        {current === 'Appearance' && <div className="settings-card preferences-card">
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
        {permanentAdmin && current === 'Agent models' &&
          <AgentSettings configuration={state.workspaceModel} actorId={user.id} />}
        {permanentAdmin && current === 'Branding' && <Branding user={user} state={state} />}
        {admin && current === 'Users' && (creating
          ? <AddUser state={state} actorId={user.id} done={returnToList} />
          : <Admin state={state} userId={user.id} add={() => setSubpage('add')} />)}
        {admin && current === 'Roles' && (creating
          ? <RoleForm actorId={user.id} done={returnToList} />
          : assignedRole
            ? <Admin state={state} userId={user.id} roleId={assignedRole.id} />
            : <Roles state={state} actorId={user.id} add={() => setSubpage('add')} showUsers={setSubpage} />)}
        {permanentAdmin && current === 'Delegate' &&
          <Delegate mobile={mobile} state={state} actorId={user.id} />}
        {current === 'Profile' && <Profile key={user.id} user={user} mobile={mobile} />}
        {current === 'Security & access' && <SecurityAccess />}
        {current === 'Switch user' && <div className="settings-card settings-list">
          {workspaceUsers(state).sort(compareNames).map(person =>
            <button key={person.id} className={'persona-row ' + (person.id === user.id ? 'selected' : '')}
              aria-pressed={person.id === user.id} onClick={() => choose(person)}>
              <UserAvatar user={person} /><span><strong>{person.name}</strong><small>{person.title}</small></span>
              {person.id === user.id && <span className="checkmark persona-check" aria-hidden="true" />}
            </button>)}
        </div>}
      </div>
    </div>
  </dialog>
}
