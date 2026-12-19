import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Box, ChartNoAxesColumn, Cpu, KeyRound, Keyboard, LockKeyhole, Paintbrush, Palette, PanelLeft, Search, ShieldCheck, SlidersHorizontal, UserRound, UserRoundCog, UsersRound, X } from 'lucide-react'
import { AgentSettings } from '../management/AgentSettings'
import { AgentUsage } from '../management/AgentUsage'
import { SkillEditor, Skills, skillTitle, type SkillEntry } from '../management/Skills'
import { Delegate, DelegationNotice } from '../management/Delegate'
import { repository, canUseAgent, connectedWorkspaceModel, normalizeHex, workspaceAccents, type WorkspaceAccent, isWorkspaceAdmin, can, findRole, workspaceUsers, type Role, type State, type User } from '../core'
import { Admin, AddUser, Roles, RoleForm } from '../management'
import { KeyBindings, type useKeyBindings } from './KeyBindings'
import { canOpenModule, modules, workspacePath } from './modules'
import { SelectControl } from './SelectControl'
import type { useTheme } from './useTheme'
import { compareNames } from './compareNames'
import { UserAvatar } from './UserAvatar'
import { SettingToggleRow } from './SettingToggleRow'
import { useEmojiPreference } from './relayPreferences'
import { Profile, SecurityAccess } from './AccountSettings'
import { useOverlayFade } from './OverlayPresence'
import { useBackdropDismiss } from './useBackdropDismiss'

const sections = [
  { title: 'Preferences', tabs: [
    { name: 'General', icon: SlidersHorizontal, keywords: 'default home view relay chat email emoji emoticons shortcodes' },
    { name: 'Appearance', icon: Palette, keywords: 'theme system light dark' },
    { name: 'Key bindings', icon: Keyboard, keywords: 'keyboard shortcuts hotkeys keybinds chat enter send new line' },
  ] },
  { title: 'Workspace settings', admin: true, tabs: [
    { name: 'Users', icon: UserRoundCog, keywords: 'add user permissions access' },
    { name: 'Roles', icon: ShieldCheck, keywords: 'add role custom permissions access' },
    { name: 'Branding', icon: Paintbrush, keywords: 'workspace accent color colour' },
  ] },
  { title: 'Agent', tabs: [
    { name: 'Skills', icon: Box, keywords: 'personal skills workspace skills promotion candidates reusable prompts instructions slash feedback codename' },
    { name: 'Workspace model', icon: Cpu, keywords: 'agent models codename provider connection openai chatgpt anthropic claude local server api key sign in' },
    { name: 'Usage', icon: ChartNoAxesColumn, keywords: 'workspace plan models requests tokens users' },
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
  try { return workspacePath(localStorage.getItem(homeKey(id)) || '') } catch { return '' }
}

type SettingsProps = {
  shortcuts: ReturnType<typeof useKeyBindings>
  mobile: boolean
  initialPage: 'General' | 'Users' | 'Profile' | 'Skills'
  user: User
  state: State
  theme: ReturnType<typeof useTheme>
  choose: (user: User) => void
  close: () => void
}

function General({user, state}: Pick<SettingsProps, 'user' | 'state'>) {
  const [autoConvert, toggleEmoji] = useEmojiPreference(user.id)
  const [emojiError, setEmojiError] = useState(false)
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
    <SettingToggleRow title="Automatically convert emoji names"
      description="Turn names like :smile: into emoji in Relay chats and emails."
      checked={autoConvert} onChange={() => {
        try { toggleEmoji(); setEmojiError(false) } catch { setEmojiError(true) }
      }}/>
    {emojiError && <p role="alert">The browser could not save your emoji preference.</p>}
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

type SettingsTab = typeof sections[number]['tabs'][number]

const SettingsLink = memo(function SettingsLink({tab, active, open}: {
  tab: SettingsTab
  active: boolean
  open: (name: string) => void
}) {
  const {name, icon: Icon} = tab
  return <button className={'nav-link' + (active ? ' active' : '')}
    aria-current={active ? 'page' : undefined} onClick={() => open(name)}>
    <Icon aria-hidden="true" /><span className="icon-label">{name}</span>
  </button>
})

function SettingsNavigation({groups, current, select}: {
  groups: {title: string; tabs: SettingsTab[]}[]
  current: string
  select: (name: string) => void
}) {
  const [query, setQuery] = useState('')
  useLayoutEffect(() => setQuery(''), [current])
  const term = query.trim().toLowerCase()
  const matches = groups.map(group => ({
    title: group.title,
    tabs: group.tabs.filter(tab => [group.title, tab.name, tab.keywords].join(' ').toLowerCase().includes(term)),
  })).filter(group => group.tabs.length)
  const open = useCallback((name: string) => {
    setQuery('')
    select(name)
  }, [select])

  return <nav id="settings-sections" className="settings-nav" aria-label="Settings sections">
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
        {group.tabs.map(tab => <SettingsLink key={tab.name} tab={tab} active={current === tab.name} open={open}/>)}
      </section>)}
      {!matches.length && <p role="status">No settings found</p>}
    </div>
  </nav>
}

export function SettingsDialog({shortcuts, mobile, initialPage, user, state, theme, choose, close}: SettingsProps) {
  const backdrop = useBackdropDismiss(close)
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<{trigger:string; fallback:string} | null>(null)
  const [selected, setSelected] = useState<string>(initialPage)
  const [subpage, setSubpage] = useState<'add' | Role | null>(null)
  const [agentEntry, setAgentEntry] = useState<SkillEntry | null>(null)
  const [detail, setDetail] = useState(true)
  const admin = can(state, user.id, 'admin')
  const permanentAdmin = isWorkspaceAdmin(state, user.id)
  const agentAccess = canUseAgent(state, user.id)
  const usageModel = permanentAdmin ? connectedWorkspaceModel(state.workspaceModel) : null
  const groups = sections.filter(section => !('admin' in section) || admin).map(group => ({
    ...group, tabs: group.tabs.filter(tab =>
      (permanentAdmin || !['Delegate', 'Branding', 'Workspace model'].includes(tab.name))
      && (tab.name !== 'Skills' || agentAccess)
      && (tab.name !== 'Usage' || usageModel !== null)
      && (tab.name !== 'Key bindings' || !mobile)),
  })).filter(group => group.tabs.length)
  const section = groups.find(group => group.tabs.some(tab => tab.name === selected))
  const current = section ? selected : 'General'
  const showDelegation = current === 'Profile' || section?.title === 'Workspace settings'
  const creating = subpage === 'add' && (current === 'Users' || current === 'Roles')
  const assignedRole = current === 'Roles' && subpage && subpage !== 'add' ? findRole(state, subpage) : undefined
  const adminOnly = agentEntry === 'new-workspace' ||
    (agentEntry && typeof agentEntry === 'object' && 'submittedBy' in agentEntry)
  const entry = current === 'Skills' && (!adminOnly || permanentAdmin) ? agentEntry : null
  const reading = entry !== null && typeof entry === 'object' && 'description' in entry
  const editingSkill = entry !== null && !reading
  const inListDetail = creating || Boolean(assignedRole) || entry !== null
  const backToList = inListDetail && (!mobile || detail)
  const toolbarTitle = !detail ? 'Settings' : inListDetail ? current : section?.title ?? 'Preferences'
  const title = entry ? skillTitle(entry) :
    assignedRole ? `Users assigned to "${assignedRole.name}" role` :
    creating ? (current === 'Roles' ? 'Add role' : 'Add user') : current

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
    // A save may finish between frames. Restore focus only after the list has mounted.
    if (!inListDetail && returnFocus.current) {
      const {trigger, fallback} = returnFocus.current
      returnFocus.current = null
      const button = node.querySelector<HTMLButtonElement>(trigger) ?? node.querySelector<HTMLButtonElement>(fallback)
      if (button) {
        button.focus()
        return
      }
    }
    if (creating || editingSkill) node.querySelector<HTMLInputElement>('input[name=name]')?.focus({preventScroll: true})
    else if (assignedRole || reading || (detail && mobile)) node.focus({preventScroll: true})
  }, [title, detail, mobile, inListDetail])

  useLayoutEffect(() => {
    if (current === selected) return
    // Expired or revoked access must also discard any open workspace editor.
    setSelected(current)
    setSubpage(null)
    setAgentEntry(null)
    panel.current?.focus({preventScroll: true})
  }, [current, selected])

  const open = useCallback((name: string) => {
    setSubpage(null)
    setAgentEntry(null)
    setSelected(name)
    setDetail(true)
  }, [])

  function showSections() {
    setDetail(false)
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>('.nav-link.active')?.focus())
  }

  function returnToList() {
    const fallback = entry === 'new-workspace' ? '[data-add-skill="workspace"]' : editingSkill ? '[data-add-skill="personal"]' : '.mg-add-trigger'
    const trigger = entry && typeof entry === 'object' ? `[data-entry-id="${CSS.escape(entry.id)}"]` :
      assignedRole ? `.mg-role-count[data-role-id="${CSS.escape(assignedRole.id)}"]` : fallback
    returnFocus.current = {trigger, fallback}
    setSubpage(null)
    setAgentEntry(null)
  }

  const closeButton = <button className="icon-button close-button settings-close" aria-label="Close settings" onClick={close}><X /></button>
  return <dialog {...backdrop} ref={dialog} className={'settings-dialog' + (detail ? ' show-detail' : '')}
    aria-label="Settings" onCancel={event => {
      // A canceled file picker also emits cancel from its input.
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      close()
    }}>
    {mobile || inListDetail ? <header className="settings-toolbar">
      {mobile && detail && <button className="icon-button" aria-label="Settings" aria-controls="settings-sections" onClick={showSections}>
        <PanelLeft aria-hidden="true" />
      </button>}
      <button className={mobile ? 'settings-back' : 'settings-back-desktop'}
        aria-label={backToList ? 'Back to ' + current : 'Back to workspace'}
        onClick={backToList ? returnToList : close}>
        <ArrowLeft size={16} aria-hidden="true" />
        <span className="icon-label">{mobile ? toolbarTitle : 'Back to ' + current}</span>
      </button>
      {closeButton}
    </header> : closeButton}
    <SettingsNavigation groups={groups} current={current} select={open}/>
    <div ref={panel} className="settings-panel primary-scroll" tabIndex={-1} role="region" aria-label={title}>
      <div className="settings-content">
        {showDelegation && <DelegationNotice mobile={mobile} state={state} userId={user.id} profile={current === 'Profile'} />}
        {!editingSkill && <h2 className={section?.title === 'Agent' ? 'agent-settings-title' : undefined}>{title}</h2>}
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
        {entry && (reading
          ? <p className="settings-card agent-reference">{entry.description}</p>
          : <SkillEditor actorId={user.id} entry={entry} done={returnToList} />)}
        {!entry && current === 'Skills' && <Skills actorId={user.id} open={setAgentEntry} membersForReview={permanentAdmin ? state.users : undefined} />}
        {permanentAdmin && current === 'Workspace model' &&
          <AgentSettings configuration={state.workspaceModel} actorId={user.id} />}
        {usageModel && current === 'Usage' && <AgentUsage state={state} model={usageModel} />}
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
