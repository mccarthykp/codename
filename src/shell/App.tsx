import { demoUserKey as userKey } from '../demoSession'
import { OverlayPresence } from './OverlayPresence'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { Bell, BookOpen, ChevronRight, ChevronUp, X } from 'lucide-react'
import { useDelegationExpiry } from './useDelegationExpiry'
import { accentPalette } from './accentPalette'
import { normalizeHex, can, permissionSource, repository, workspaceUsers, type State, type User } from '../core'
import { Buying } from '../buying/Buying'
import { Finance, Approvals } from '../management'
import { canOpenModule, modules } from './modules'
import { Directory } from './Directory'
import { Inbox } from './Inbox'
import { NotificationStack } from './NotificationStack'
import { AccountMenu } from './AccountMenu'
import { AgentIcon } from './AgentIcon'
import { AgentLabel } from './AgentLabel'
import { AgentConversation, AgentModels, AgentToolbar, useAgentTabs } from './AgentTabs'
import { compareNames } from './compareNames'
import { UserAvatar } from './UserAvatar'
import { SettingsDialog, preferredHome } from './SettingsDialog'
import { useFieldCaret } from './useFieldCaret'
import { useTheme } from './useTheme'
import { NavigationGroup } from './NavigationGroup'
import { ShortcutContext, useDashboardShortcuts, useKeyBindings } from './KeyBindings'
import { WorkspaceTooltip } from './WorkspaceTooltip'
import { useDrawerOpen, useSidebarSize, type SidebarSize } from './useSidebarPreference'
import { useSidebarSelection } from './useSidebarSelection'
import { SidebarResizer } from './SidebarResizer'
import { desktopLayout, mobileLayout, useMotionClasses } from './motion'
import { ViewTabsHost } from './ViewTabs'
import { Guide } from './Guide'

const mobileViewport = window.matchMedia('(max-width:760px)')
// Leave room for the primary view between the expanded sidebar and a side pane.
const narrowViewport = window.matchMedia('(max-width:1084px)')
const hasOwnScroll = (path: string) => path === 'guide' || path === 'inbox'
function subscribeViewport(update: () => void) {
  mobileViewport.addEventListener('change', update)
  narrowViewport.addEventListener('change', update)
  return () => {
    mobileViewport.removeEventListener('change', update)
    narrowViewport.removeEventListener('change', update)
  }
}

const route = () => window.location.hash.slice(1).replace(/^\/+/, '')
function readUser() {
  const { users } = repository.getSnapshot()
  try { return users.find(u=>u.id === sessionStorage.getItem(userKey)) || users[0] }
  catch { return users[0] }
}

function landing(state:State, u:User, skipInbox = false) {
  const home = preferredHome(u.id)
  const page = modules.find(item => item.path === home && !(skipInbox && item.path === 'inbox'))
  if (page && canOpenModule(state, u.id, page)) return page.path
  if(u.role==='finance') {
    if(can(state,u.id,'finance')) return 'finance'
    if(can(state,u.id,'review')) return 'approvals'
  }
  return 'catalog'
}

// Storage events decode the whole demo, even when only the inbox changed.
// Compare once per publication so an arrival cannot rerender the dashboard.
let lastSnapshot: State | undefined
let dashboard: State
let dashboardKey: string
function getDashboardSnapshot() {
  const next = repository.getSnapshot()
  if (lastSnapshot !== next) {
    lastSnapshot = next
    const key = JSON.stringify({...next, notifications: undefined})
    if (dashboardKey !== key) {
      dashboardKey = key
      dashboard = next
    }
  }
  return dashboard
}

function NotificationBell({bell, userId, shortcut, mobile, showingInbox, panelOpen, toggle}: {
  bell: RefObject<HTMLButtonElement>
  userId: string
  shortcut?: string
  mobile: boolean
  showingInbox: boolean
  panelOpen: boolean
  toggle: (keyboard: boolean) => void
}) {
  const unread = useSyncExternalStore(repository.subscribe, () =>
    repository.getSnapshot().notifications.filter(n => n.userId === userId && !n.read).length)
  return <button ref={bell} className="bell-button icon-button" aria-keyshortcuts={shortcut} data-tooltip="left"
    data-tooltip-label={panelOpen ? 'Close notifications' : 'Notifications'}
    aria-current={showingInbox ? 'page' : undefined}
    aria-expanded={mobile ? undefined : panelOpen} aria-controls={mobile ? undefined : 'notification-panel'}
    aria-label={showingInbox ? 'Close notifications' : 'Notifications, '+unread+' unread'}
    onClick={event => toggle(event.isTrusted && event.detail === 0)}>
    <span className="bell-symbol" aria-hidden="true"><Bell/>{unread > 0 && <i/>}</span>
    {mobile ? <X className="bell-close" aria-hidden="true"/> : <ChevronUp className="bell-close" aria-hidden="true"/>}
  </button>
}

export function App() {
  const state=useSyncExternalStore(repository.subscribe, getDashboardSnapshot)
  // Apply before paint, including dialogs and menus rendered outside the workspace.
  useLayoutEffect(() => {
    const root = document.documentElement
    const hex = normalizeHex(state.accent)
    const palette = hex ? accentPalette(hex) : {}
    root.dataset.workspaceAccent = hex ? 'Custom' : state.accent
    for (const [role, value] of Object.entries(palette)) root.style.setProperty(role, value)
    return () => {
      delete root.dataset.workspaceAccent
      for (const role of Object.keys(palette)) root.style.removeProperty(role)
    }
  }, [state.accent])
  useDelegationExpiry(state.delegation)
  const [selectedUser,setUser]=useState(readUser)
  const user = state.users.find(person => person.id === selectedUser.id) ?? selectedUser
  const [path,setPath]=useState(() => route() || landing(state, user))
  const theme = useTheme()
  useFieldCaret()
  const [settingsPage, setSettingsPage] = useState<'General' | 'Users' | 'Profile' | null>(null)
  const isMobile = useSyncExternalStore(subscribeViewport, () => mobileViewport.matches)
  const narrow = useSyncExternalStore(subscribeViewport, () => narrowViewport.matches)
  const visible = modules.filter(item => canOpenModule(state, user.id, item))
  const agentAccess = visible.some(item => item.path === 'agent')
  const [agentRequested, setAgentOpen] = useState(false)
  const agentOpen = agentAccess && agentRequested
  useLayoutEffect(() => {
    if (!agentAccess) setAgentOpen(false)
  }, [agentAccess])
  const agentButton = useRef<HTMLButtonElement>(null)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [inboxOrigin, setInboxOrigin] = useState<{path: string; top: number} | null>(null)
  const [noticeVisit, setNoticeVisit] = useState(0)
  const noticeDestination = useRef<string | null>(null)
  const panelOpen = inboxOpen && !isMobile
  const bell = useRef<HTMLButtonElement>(null)
  const focusInbox = useRef(false)
  const [drawerOpen, openMobile] = useDrawerOpen(user.id)
  const {size: sidebarSize, resize: setSidebarSize, lastWidth} = useSidebarSize(user.id)
  const [dragCompact, previewSidebar] = useState<boolean | null>(null)
  const mobileOpen = isMobile && drawerOpen
  const workspace = useRef<HTMLDivElement>(null)
  const shortcuts = useKeyBindings(user.id, !isMobile, agentAccess)
  const {bindings} = shortcuts
  const openPreferences = useCallback(() => setSettingsPage('General'), [])
  const [panelPresent, setPanelPresent] = useState(false)
  const sidePaneOpen = !isMobile && (inboxOpen || agentOpen)
  const forcedRail = narrow && sidePaneOpen
  const railOnly = dragCompact ?? (sidebarSize === 'compact' || forcedRail)
  const resizeSidebar = useCallback((size: SidebarSize) => {
    if (forcedRail && size !== 'compact') {
      setAgentOpen(false)
      setInboxOpen(false)
    }
    setSidebarSize(size)
  }, [forcedRail, setSidebarSize])
  const toggleSidebar = useCallback(() => {
    if (dragCompact === null) resizeSidebar(railOnly ? 'full' : 'compact')
  }, [dragCompact, railOnly, resizeSidebar])
  useDashboardShortcuts(workspace, shortcuts, openPreferences, toggleSidebar)
  const primaryScroll = useRef<HTMLDivElement>(null)
  const [tabsHost, setTabsHost] = useState<HTMLDivElement | null>(null)
  const tabsLayout = useMemo(() => ({host: tabsHost, scrollRef: primaryScroll}), [tabsHost])
  const [railHost, setRailHost] = useState<HTMLDivElement | null>(null)
  // The Agent label can change width with the font. Measure before sampling the pane endpoints.
  useLayoutEffect(() => {
    const button = agentButton.current
    if (button) workspace.current?.style.setProperty('--agent-button-width', button.getBoundingClientRect().width + 'px')
  }, [agentOpen, agentAccess, isMobile])
  useMotionClasses(workspace, {
    compact: railOnly,
    'nav-open': mobileOpen,
    'agent-open': !isMobile && agentOpen,
    'pane-open': sidePaneOpen,
    'inbox-open': isMobile ? path === 'inbox' : panelOpen,
  }, isMobile ? mobileLayout : desktopLayout, dragCompact !== null ? '--disclosure-duration-ms' : '--nav-duration-ms')
  useLayoutEffect(() => {
    primaryScroll.current?.toggleAttribute('inert', mobileOpen)
    bell.current?.toggleAttribute('inert', mobileOpen)
  }, [mobileOpen])
  const primaryPosition = useRef<{path: string; userId: string; top: number} | null>(null)
  const profileLanding = useRef<string | null>(null)
  const mobileToggle=useRef<HTMLButtonElement>(null)
  const side=useRef<HTMLElement>(null)
  const base=path.split('/')[0]
  useSidebarSelection(side, base, isMobile ? 'mobile' : railOnly ? 'compact' : 'expanded', user.id)
  const active=modules.find(m=>m.path===base)
  // Keep the mobile page mounted behind Notifications, including its selected pills and filters.
  const showingInbox = base === 'inbox'
  const viewPath = showingInbox && inboxOrigin ? inboxOrigin.path : path
  const viewBase = viewPath.split('/')[0]
  const agentView = viewBase === 'agent' && agentAccess
  const chats = useAgentTabs(user.id, agentView
    ? state.agentChats?.filter(chat => can(state, user.id, chat.permission ?? 'codenameModel'))
    : undefined)
  useLayoutEffect(() => {
    if (agentView) primaryScroll.current?.scrollTo(0, 0)
  }, [agentView, chats.active])
  const view = showingInbox ? modules.find(m => m.path === viewBase) : active
  const allowed = viewBase === 'admin' ? can(state, user.id, 'admin') : !view || visible.includes(view)
  const delegatedView = allowed && !settingsPage && active && [...(active.anyOf ?? []), active.actionPermission]
    .some(permission => permission && permissionSource(state, user.id, permission) === 'delegated')
  // Honor mobile bookmarks and the Notifications home preference on desktop.
  useLayoutEffect(() => {
    if (isMobile) {
      setAgentOpen(false)
      setInboxOpen(false)
    } else if (path === 'inbox') {
      const home = landing(state, user, true)
      window.history.replaceState(window.history.state, '', '#' + home)
      setPath(home)
      setInboxOpen(true)
    }
  }, [isMobile, path, state, user])
  useEffect(() => {
    const panel = workspace.current?.querySelector<HTMLElement>('#notification-panel')
    const animations = panel?.getAnimations?.() ?? []
    if (!panelOpen) {
      // Keep the cards in place while the pane shrinks, including a quick reversal.
      if (!animations.length) return setPanelPresent(false)
      let cancelled = false
      void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
        if (!cancelled) setPanelPresent(false)
      })
      return () => { cancelled = true }
    }
    setPanelPresent(true)
    if (panel && focusInbox.current) {
      focusInbox.current = false
      void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
        if (!panel.inert && document.activeElement === bell.current) {
          panel.querySelector<HTMLButtonElement>('.inbox-tools button')?.focus({preventScroll: true})
        }
      })
    }
  }, [panelOpen, isMobile])
  useEffect(() => {
    if (!sidePaneOpen) return
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open], .account-menu')) return
      // Let an open native picker consume the first Escape without closing its pane.
      if (event.target instanceof HTMLOptionElement || (CSS.supports('selector(select:open)') && document.querySelector('select:open'))) return
      if (agentOpen && (!panelOpen || !(event.target instanceof Element && event.target.closest('#notification-panel, .bell-button')))) {
        setAgentOpen(false)
        if (event.target instanceof Element && event.target.closest('#agent-panel')) agentButton.current?.focus({preventScroll: true})
      } else {
        setInboxOpen(false)
        if (event.target instanceof Element && event.target.closest('#notification-panel')) bell.current?.focus({preventScroll: true})
      }
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [sidePaneOpen, panelOpen, agentOpen])
  // Older bookmarks opened the permissions editor as a standalone page.
  useLayoutEffect(() => {
    if (base !== 'admin' || !allowed) return
    const home = landing(state, user)
    window.history.replaceState(window.history.state, '', '#' + home)
    setPath(home)
    setSettingsPage('Users')
  }, [base, allowed, state, user])
  const moduleNames = [...new Set(visible.flatMap(m => m.group ? [m.group] : []))]
  const groups: (string | null)[] = moduleNames.sort((a, b) => a.localeCompare(b, 'en'))
  if (visible.some(item => item.group === null)) groups.unshift(null)
  const workspaceName = <strong className="workspace-name">Demo Workspace</strong>
  const pageTitle=active && allowed ? active.title : base==='guide' ? 'Demo guide' : 'Workspace'
  useEffect(()=>{
    const changed = () => {
      const next = route() || landing(repository.getSnapshot(), user)
      if (mobileViewport.matches && hasOwnScroll(next) && !hasOwnScroll(path)) {
        primaryPosition.current = {path, userId: user.id, top: primaryScroll.current?.scrollTop ?? 0}
      }
      if (mobileViewport.matches && profileLanding.current !== next) openMobile(false)
      profileLanding.current = null
      setPath(next)
    }
    window.addEventListener('hashchange',changed)
    return ()=>window.removeEventListener('hashchange',changed)
  },[openMobile, user, path])
  useLayoutEffect(() => {
    const previous = primaryPosition.current
    const returning = mobileViewport.matches && previous?.path === path && previous.userId === user.id
    const origin = inboxOrigin?.path === path && !noticeDestination.current ? inboxOrigin : null
    const scroll = path === 'guide' && origin ? document.getElementById('main-content') : primaryScroll.current
    scroll?.scrollTo(0, origin?.top ?? (returning ? previous.top : 0))
    if (inboxOrigin && path !== 'inbox') setInboxOrigin(null)
    if (noticeDestination.current === path) {
      document.getElementById('main-content')?.focus({preventScroll: true})
      noticeDestination.current = null
    }
    if (!hasOwnScroll(path)) primaryPosition.current = null
  }, [path, user.id, noticeVisit])
  useEffect(()=>{document.title=pageTitle+' · Demo Workspace'},[pageTitle])
  useEffect(()=>{
    if(!mobileOpen) return
    const toggle = mobileToggle.current
    if (!toggle) return
    toggle.focus({preventScroll:true})
    const stop=(event:KeyboardEvent)=>{
      if (event.target !== toggle && !side.current?.contains(event.target as Node)) return
      if(event.key==='Escape') {openMobile(false);toggle.focus({preventScroll:true})}
      if(event.key==='Tab' && side.current) {
        const links=Array.from(side.current.querySelectorAll<HTMLElement>('a,button')).filter(el=>el.offsetParent!==null && !el.closest('[inert]'))
        if (event.target === toggle) {
          event.preventDefault()
          const next = event.shiftKey ? links.at(-1) : links[0]
          next?.focus()
        } else if (event.target === (event.shiftKey ? links[0] : links.at(-1))) {
          event.preventDefault()
          toggle.focus({preventScroll:true})
        }
      }
    }
    document.addEventListener('keydown',stop)
    return ()=>document.removeEventListener('keydown',stop)
  },[mobileOpen,openMobile])
  function dismissDrawer() {
    if (mobileViewport.matches) openMobile(false)
  }
  function navigate(next:string) {
    dismissDrawer()
    if(route()===next) setPath(next)
    else window.location.hash=next
  }
  function toggleMobileInbox() {
    if (showingInbox) {
      // Only pop a history entry created by this bell. Bookmarks have no return page.
      if (inboxOrigin) window.history.back()
      else navigate(landing(state, user, true))
      return
    }
    const scroll = base === 'guide' ? document.getElementById('main-content') : primaryScroll.current
    window.history.pushState(null, '', '#inbox')
    setInboxOrigin({path, top: scroll?.scrollTop ?? 0})
    setPath('inbox')
  }
  function choose(next:User) {
    try { sessionStorage.setItem(userKey,next.id) } catch { /* This tab retains the choice in memory. */ }
    const destination = landing(state,next)
    if (next.id === user.id) dismissDrawer()
    profileLanding.current = route() === destination ? null : destination
    setSettingsPage(null)
    setAgentOpen(false)
    setInboxOpen(false)
    setInboxOrigin(null)
    setUser(next)
    setPath(destination)
    if (profileLanding.current) window.location.hash = destination
  }
  if (!state.grants[user.id]) {
    return <main className="profile-picker">
      <section>
        <h1>Choose a demo user</h1>
        <p>{user.name} is no longer in this workspace.</p>
        {workspaceUsers(state).sort(compareNames).map(person =>
          <button key={person.id} className="persona-row" onClick={() => choose(person)}>
            <UserAvatar user={person} /><span><strong>{person.name}</strong><small>{person.title}</small></span>
          </button>)}
      </section>
    </main>
  }
  const props={state,userId:user.id,navigate,path:viewPath}
  const inboxProps = {
    userId: user.id,
    navigate: (next: string) => {
      setInboxOpen(false)
      noticeDestination.current = next
      // Reopen the original queue even when a different pill is active on this same URL.
      if (next === viewPath) setNoticeVisit(value => value + 1)
      navigate(next)
    },
    openProfile: () => {
      setInboxOpen(false)
      setSettingsPage('Profile')
    },
  }
  return <ShortcutContext.Provider value={bindings}><div ref={workspace} className="workspace">
    <a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus()}}>Skip to content</a>
    <div className="side-scrim" aria-hidden="true" onClick={()=>{openMobile(false);mobileToggle.current?.focus()}}/>
    <aside id="workspace-sidebar" className="sidebar" ref={side} aria-label="Workspace sidebar"><nav className="area-rail overlay-scroll" aria-label="Workspace areas">
      <div className="rail-brand"><span className="company-logo" role="img" aria-label="Company logo"/></div>
      <div className="rail-modules" ref={node => node?.toggleAttribute('inert', !railOnly || isMobile)}>
        {/* Recreate the portal target when access changes so new groups keep alphabetical order. */}
        <div key={groups.join(':')} ref={setRailHost} />
      </div>
      <div className="rail-footer">
        <a href="#guide" aria-keyshortcuts={bindings.guide} data-tooltip="right" aria-label="Demo guide" aria-current={base === 'guide' ? 'page' : undefined}
          className="guide-link" onClick={dismissDrawer}>
          <BookOpen size={16} aria-hidden="true"/></a>
        <AccountMenu key={user.id} available={!isMobile || mobileOpen} user={user} admin={can(state, user.id, 'admin')} openSettings={setSettingsPage} />
      </div>
    </nav><div id="module-panel" className="nav-panel overlay-scroll">
    <nav className={isMobile ? undefined : "overlay-scroll"} aria-label="Primary navigation">{groups.map(group =>
      <NavigationGroup key={user.id + ':' + group} group={group} userId={user.id} items={visible.filter(m => m.group === group)}
        railHost={railHost} active={base} onNavigate={dismissDrawer}/>)}</nav>
    </div></aside>
    {!isMobile && <SidebarResizer key={'resize:' + user.id} tabs={visible.map(item => item.path).join()} size={forcedRail ? 'compact' : sidebarSize}
      lastWidth={lastWidth} shortcut={bindings.sidebar} preview={previewSidebar} resize={resizeSidebar} toggle={toggleSidebar}/>}
    {!isMobile && <div className="desktop-brand">{workspaceName}</div>}
    {!isMobile && <WorkspaceTooltip key={[user.id, path, railOnly].join(':')} root={workspace} assigned={shortcuts.assigned} />}
    {!panelOpen && !showingInbox && <NotificationStack key={user.id} {...inboxProps} mobile={isMobile} bell={bell} />}
    {!isMobile && <aside id="notification-panel" className="side-pane inbox-panel" aria-label="Notifications"
      ref={node => node?.toggleAttribute('inert', !panelOpen)}>
      {(panelOpen || panelPresent) && <Inbox key={user.id} {...inboxProps} panel />}
    </aside>}
    {!isMobile && agentAccess && <aside id="agent-panel" className="side-pane agent-panel" aria-label="Agent"
      ref={node => node?.toggleAttribute('inert', !agentOpen)}>
      <header>
        <h2>New chat</h2>
        <button type="button" className="icon-button ml-auto" aria-label="Close Agent" onClick={() => {
          setAgentOpen(false)
          agentButton.current?.focus({preventScroll:true})
        }}><X aria-hidden="true"/></button>
      </header>
      <div className="overlay-scroll"><AgentModels state={state} userId={user.id} pane /></div>
    </aside>}
    <div className="work-body"><header className="topbar">
      <div className="content-column topbar-controls">
        {isMobile && <button ref={mobileToggle} className="mobile-toggle" aria-controls="workspace-sidebar"
          aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileOpen}
          onClick={() => openMobile(open => !open)}>
          <span className="company-logo" aria-hidden="true"/>
          {workspaceName}
          <span className="menu-icon" aria-hidden="true"><i/><i/><i/></span>
          <span className="menu-close" aria-hidden="true"><X/></span>
        </button>}
        {agentView && !isMobile ? <AgentToolbar chats={chats}/> : <div className="breadcrumb">
          {allowed && active?.group && <>
            <span>{active.group}</span>
            <ChevronRight className="crumb-separator" size={12} aria-hidden="true"/>
          </>}
          <strong><span>{pageTitle}</span></strong>
        </div>}
        {delegatedView && <span className="delegated-label">Delegated access</span>}
        <NotificationBell bell={bell} userId={user.id} shortcut={bindings.notifications}
          mobile={isMobile} showingInbox={showingInbox} panelOpen={panelOpen} toggle={keyboard => {
            if (isMobile) return toggleMobileInbox()
            focusInbox.current = !panelOpen && keyboard
            setInboxOpen(open => !open)
          }}/>
      </div>
      {isMobile && agentView && !showingInbox && <div className="content-column mobile-chat-bar"
        ref={node => node?.toggleAttribute('inert', mobileOpen)}>
        <AgentToolbar chats={chats}/>
      </div>}
    </header>
    <div className="primary-scroll" ref={primaryScroll} onScroll={({ currentTarget }) => {
      // Grow the fade with the scroll distance while keeping its top edge opaque.
      const depth = Math.min(56, Math.max(0, currentTarget.scrollTop)) + 'px'
      const style = tabsHost?.style
      if (style && style.getPropertyValue('--edge-depth') !== depth) style.setProperty('--edge-depth', depth)
    }}>
    <div className="view-bar" hidden={showingInbox} ref={setTabsHost} />
    <ViewTabsHost.Provider value={tabsLayout}>
    <main className={isMobile && viewBase === 'guide' ? 'content-column mobile-view-scroll overlay-scroll' : 'content-column'}
      hidden={showingInbox} id={showingInbox ? undefined : 'main-content'} tabIndex={-1} key={user.id}>
      {!allowed ? <section className="blank"><h1>Access restricted</h1><p>Your administrator manages access to this view.</p><button className="shell-button" onClick={()=>navigate(landing(state,user))}>Open my workspace</button></section> :
      viewBase==='catalog' || viewBase==='orders' ? <Buying {...props} page={viewBase}/> : viewBase==='suppliers' ? <Directory {...props}/> :
      viewBase==='finance'?<Finance noticeVisit={noticeVisit} {...props}/> : viewBase==='approvals'?<Approvals noticeVisit={noticeVisit} {...props}/> : viewBase==='guide'?<Guide/> :
      agentView && chats.current ? <AgentConversation chat={chats.current}/> :
      agentView ? <section className="shell-page" aria-label="Agent"><AgentModels state={state} userId={user.id} /></section> :
      viewBase==='inbox' ? null : <section className="blank"><h1>Page unavailable</h1><a href="#catalog">Open material sourcing</a></section>}
    </main></ViewTabsHost.Provider>
    {showingInbox && <main id="main-content" tabIndex={-1} className="content-column mobile-view-scroll overlay-scroll">
      <Inbox {...inboxProps}/>
    </main>}
    </div>
    </div>
    {!isMobile && agentAccess && <button ref={agentButton} type="button" className="agent-button" aria-keyshortcuts={bindings.agent} aria-controls="agent-panel"
      data-tooltip="left" data-tooltip-label={agentOpen ? 'Close Agent' : 'New chat'}
      aria-expanded={agentOpen} onClick={() => setAgentOpen(open => !open)}>
      <AgentIcon aria-hidden="true"/><AgentLabel/>
    </button>}
    <OverlayPresence>
      {settingsPage && <SettingsDialog shortcuts={shortcuts} mobile={isMobile} initialPage={settingsPage} user={user} state={state} theme={theme} choose={choose}
        close={() => {
          if (isMobile) openMobile(true)
          setSettingsPage(null)
        }} />}
    </OverlayPresence>
  </div></ShortcutContext.Provider>
}
