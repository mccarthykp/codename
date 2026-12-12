import { OverlayPresence } from './OverlayPresence'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { Bell, BookOpen, ChevronDown, ChevronRight, Layers, PanelLeft, X } from 'lucide-react'
import { useDelegationExpiry } from './useDelegationExpiry'
import { can, permissionSource, repository, workspaceUsers, type State, type User } from '../core'
import { Buying } from '../buying/Buying'
import { Finance, Approvals } from '../management'
import { modules } from './modules'
import { Directory } from './Directory'
import { Inbox } from './Inbox'
import { AccountMenu } from './AccountMenu'
import { compareNames } from './compareNames'
import { UserAvatar } from './UserAvatar'
import { SettingsDialog, preferredHome } from './SettingsDialog'
import { useTheme } from './useTheme'
import { NavigationGroup } from './NavigationGroup'
import { WorkspaceTooltip } from './WorkspaceTooltip'
import { useSidebarPreference } from './useSidebarPreference'
import { desktopNavigation, mobileNavigation, noSurfaces, useMotionClass } from './motion'
import { ViewTabsHost } from './ViewTabs'
import { Guide } from './Guide'

// Keep a stationary series of clicks on a toggle that moves with the sidebar.
const repeatClickWindowMs = 450
const repeatClickRadius = 8
const mobileViewport = window.matchMedia('(max-width:760px)')
function subscribeViewport(update: () => void) {
  mobileViewport.addEventListener('change', update)
  return () => mobileViewport.removeEventListener('change', update)
}
const userKey = 'forgeworks.session.user.v1'
const route = () => window.location.hash.slice(1).replace(/^\/+/, '')
function readUser() {
  const { users } = repository.getSnapshot()
  try { return users.find(u=>u.id === sessionStorage.getItem(userKey)) || users[0] }
  catch { return users[0] }
}

function landing(state:State, u:User) {
  const home = preferredHome(u.id)
  const page = modules.find(item => item.path === home)
  if (page && (!page.permission || can(state, u.id, page.permission))) return page.path
  if(u.role==='finance') {
    if(can(state,u.id,'finance')) return 'finance'
    if(can(state,u.id,'review')) return 'approvals'
  }
  return 'catalog'
}

export function App() {
  const state=useSyncExternalStore(repository.subscribe, repository.getSnapshot)
  useDelegationExpiry(state.delegation)
  const [selectedUser,setUser]=useState(readUser)
  const user = state.users.find(person => person.id === selectedUser.id) ?? selectedUser
  const [path,setPath]=useState(() => route() || landing(state, user))
  const theme = useTheme()
  const [settingsPage, setSettingsPage] = useState<'General' | 'Users' | null>(null)
  const isMobile = useSyncExternalStore(subscribeViewport, () => mobileViewport.matches)
  const [drawerOpen, openMobile] = useSidebarPreference(user.id, 'drawerOpen')
  const [compact, setCompact] = useSidebarPreference(user.id, 'compact')
  const mobileOpen = isMobile && drawerOpen
  const workspace = useRef<HTMLDivElement>(null)
  const primaryScroll = useRef<HTMLDivElement>(null)
  const [tabsHost, setTabsHost] = useState<HTMLDivElement | null>(null)
  const [railHost, setRailHost] = useState<HTMLDivElement | null>(null)
  useMotionClass(workspace, 'compact', compact, isMobile ? noSurfaces : desktopNavigation)
  useMotionClass(workspace, 'nav-open', mobileOpen, isMobile ? mobileNavigation : noSurfaces)
  const profileLanding = useRef<string | null>(null)
  const mobileToggle=useRef<HTMLButtonElement>(null)
  const mobileClose=useRef<HTMLButtonElement>(null)
  const side=useRef<HTMLElement>(null)
  const toggleOrigin = useRef<{ x: number; y: number; time: number; mobile: boolean } | null>(null)
  const base=path.split('/')[0]
  const active=modules.find(m=>m.path===base)
  const allowed = base === 'admin' ? can(state, user.id, 'admin') : !active?.permission || can(state, user.id, active.permission)
  const delegatedView = allowed && !settingsPage && active && [active.permission, active.actionPermission]
    .some(permission => permission && permissionSource(state, user.id, permission) === 'delegated')
  // Older bookmarks opened the permissions editor as a standalone page.
  useLayoutEffect(() => {
    if (base !== 'admin' || !allowed) return
    const home = landing(state, user)
    window.history.replaceState(window.history.state, '', '#' + home)
    setPath(home)
    setSettingsPage('Users')
  }, [base, allowed, state, user])
  const unread=state.notifications.filter(n=>n.userId===user.id && !n.read).length
  const visible=modules.filter(m=>!m.permission || can(state,user.id,m.permission))
  const groups = [...new Set(visible.flatMap(m => m.group ? [m.group] : []))].sort((a, b) => a.localeCompare(b, 'en'))
  const workspaceName = <strong className="workspace-name">Demo Workspace</strong>
  const PageIcon = active && allowed ? active.icon : BookOpen
  const pageTitle=active && allowed ? active.title : base==='guide' ? 'Demo guide' : 'Workspace'
  useEffect(()=>{
    const changed = () => {
      const next = route() || landing(repository.getSnapshot(), user)
      if (mobileViewport.matches && profileLanding.current !== next) openMobile(false)
      profileLanding.current = null
      toggleOrigin.current = null
      setPath(next)
    }
    window.addEventListener('hashchange',changed)
    return ()=>window.removeEventListener('hashchange',changed)
  },[openMobile, user])
  useLayoutEffect(() => { primaryScroll.current?.scrollTo(0, 0) }, [path, user.id])
  useEffect(()=>{document.title=pageTitle+' · Demo Workspace'},[pageTitle])
  useEffect(()=>{
    if(!mobileOpen) return
    mobileClose.current?.focus({preventScroll:true})
    const stop=(event:KeyboardEvent)=>{
      if (!side.current?.contains(event.target as Node)) return
      if(event.key==='Escape') {openMobile(false);mobileToggle.current?.focus()}
      if(event.key==='Tab' && side.current) {
        const items=Array.from(side.current.querySelectorAll<HTMLElement>('a,button')).filter(el=>el.offsetParent!==null && !el.closest('[inert]'))
        if(event.shiftKey && document.activeElement===items[0]) {event.preventDefault();items.at(-1)?.focus()}
        else if(!event.shiftKey && document.activeElement===items.at(-1)) {event.preventDefault();items[0]?.focus()}
      }
    }
    document.addEventListener('keydown',stop)
    return ()=>document.removeEventListener('keydown',stop)
  },[mobileOpen,openMobile])
  function toggleNavigation(mobile: boolean) {
    if (mobile) {
      if (mobileOpen) mobileToggle.current?.focus({preventScroll:true})
      openMobile(open => !open)
    } else setCompact(value => !value)
  }

  function clickToggle(event: MouseEvent<HTMLButtonElement>, mobile: boolean) {
    toggleOrigin.current = event.detail ? { x: event.clientX, y: event.clientY, time: event.timeStamp, mobile } : null
    toggleNavigation(mobile)
  }

  function repeatToggle(event: MouseEvent<HTMLDivElement>) {
    const origin = toggleOrigin.current
    if (!origin) return
    if (event.target instanceof Element && event.target.closest('dialog')) {
      toggleOrigin.current = null
      return
    }
    // Reversed animations can finish between clicks. Recognize the input
    // sequence independently of paint timing and animation API support.
    if (!event.detail || event.timeStamp - origin.time > repeatClickWindowMs ||
        Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > repeatClickRadius ||
        origin.mobile !== (window.innerWidth <= 760)) {
      toggleOrigin.current = null
      return
    }
    origin.time = event.timeStamp
    event.preventDefault()
    event.stopPropagation()
    toggleNavigation(origin.mobile)
  }

  function dismissDrawer() {
    if (mobileViewport.matches) openMobile(false)
  }
  function navigate(next:string) {
    dismissDrawer()
    if(route()===next) setPath(next)
    else window.location.hash=next
  }
  function choose(next:User) {
    try { sessionStorage.setItem(userKey,next.id) } catch { /* This tab retains the choice in memory. */ }
    const destination = landing(state,next)
    if (next.id === user.id) dismissDrawer()
    toggleOrigin.current = null
    profileLanding.current = route() === destination ? null : destination
    setSettingsPage(null)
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
  const props={state,userId:user.id,navigate,path}
  return <div ref={workspace} className="workspace" onClickCapture={repeatToggle}>
    <a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus()}}>Skip to content</a>
    <div className="side-scrim" aria-hidden="true" onClick={()=>{openMobile(false);mobileToggle.current?.focus()}}/>
    <aside className="sidebar" ref={side} aria-label="Workspace sidebar"><nav className="area-rail overlay-scroll" aria-label="Workspace areas">
      <div className="rail-brand"><img className="company-logo" src={import.meta.env.BASE_URL+'mark.svg'} alt="Company logo"/></div>
      <div className="rail-modules" ref={node => node?.toggleAttribute('inert', !compact || isMobile)}>
        {/* Recreate the portal target when access changes so new groups keep alphabetical order. */}
        <div key={groups.join(':')} ref={setRailHost} />
      </div>
      <div className="rail-footer">
        <a href="#guide" data-tooltip="right" aria-label="Demo guide" aria-current={base === 'guide' ? 'page' : undefined}
          className="guide-link" onClick={dismissDrawer}>
          <BookOpen size={16} aria-hidden="true"/></a>
        <AccountMenu key={user.id + mobileOpen} user={user} admin={can(state, user.id, 'admin')} openSettings={setSettingsPage} />
      </div>
    </nav><div id="module-panel" className="nav-panel overlay-scroll">
    <div className="brand">
      {isMobile && workspaceName}
      <button ref={mobileClose} className="mobile-close close-button" data-tooltip="left" aria-label="Close navigation" onClick={event => clickToggle(event, true)}><X size={18}/></button>
    </div>
    <nav className={isMobile ? undefined : "overlay-scroll"} aria-label="Primary navigation">{groups.map(group =>
      <NavigationGroup key={user.id + group} group={group} userId={user.id} items={visible.filter(m => m.group === group)}
        railHost={railHost} active={base} onNavigate={dismissDrawer}/>)}</nav>
    </div></aside>
    {!isMobile && <div className="desktop-brand">{workspaceName}</div>}
    <WorkspaceTooltip key={[user.id, path, compact, mobileOpen].join(':')} root={workspace} />
    <div className="work-body"><header className="topbar">
      <div className="content-column topbar-controls">
        <button ref={mobileToggle} className="mobile-toggle" aria-label="Open navigation" aria-expanded={mobileOpen} data-tooltip="right" onClick={event => clickToggle(event, true)}>
          <img className="company-logo" src={import.meta.env.BASE_URL+'mark.svg'} alt=""/>
          {isMobile && <><span>Demo Workspace</span><ChevronDown size={16} aria-hidden="true"/></>}
        </button>
        <button className="icon-button rail-toggle" aria-expanded={!compact} aria-controls="module-panel" data-tooltip="right" data-tooltip-label={compact ? 'Expand sidebar' : 'Collapse sidebar'} aria-label="Toggle sidebar size" onClick={event => clickToggle(event, false)}><PanelLeft size={18}/></button>
        <div className="breadcrumb"><span><Layers size={14} aria-hidden="true"/><span className="icon-label">{allowed && active?.group ? active.group : 'Workspace'}</span></span>
          <ChevronRight className="crumb-separator" size={12} aria-hidden="true"/><strong><PageIcon size={14} aria-hidden="true"/><span>{pageTitle}</span></strong></div>
        {delegatedView && <span className="delegated-label">Delegated access</span>}
        <button className="bell-button icon-button" data-tooltip="left" data-tooltip-label="Notifications" aria-current={base === 'inbox' ? 'page' : undefined} aria-label={'Notifications, '+unread+' unread'} onClick={()=>navigate('inbox')}><Bell size={19}/>{unread>0 && <i/>}</button>
      </div>
    </header>
    <div className="primary-scroll" ref={primaryScroll} onScroll={({ currentTarget }) => {
      // Grow the fade with the scroll distance while keeping its top edge opaque.
      const depth = Math.min(56, Math.max(0, currentTarget.scrollTop)) + 'px'
      const style = tabsHost?.style
      if (style && style.getPropertyValue('--edge-depth') !== depth) style.setProperty('--edge-depth', depth)
    }}>
    <div className="view-bar" ref={setTabsHost} />
    <ViewTabsHost.Provider value={{host: tabsHost, scrollRef: primaryScroll}}><main className="content-column" id="main-content" tabIndex={-1} key={user.id+'-'+base}>
      {!allowed ? <section className="blank"><h1>Access restricted</h1><p>Your administrator manages access to this view.</p><button className="shell-button" onClick={()=>navigate(landing(state,user))}>Open my workspace</button></section> :
      base==='catalog' || base==='orders' ? <Buying {...props} page={base}/> : base==='suppliers' ? <Directory {...props}/> : base==='inbox'?<Inbox {...props}/> :
      base==='finance'?<Finance {...props}/> : base==='approvals'?<Approvals {...props}/> : base==='guide'?<Guide/> :
      <section className="blank"><h1>Page unavailable</h1><a href="#catalog">Open material sourcing</a></section>}
    </main></ViewTabsHost.Provider></div>
    {isMobile && <nav aria-label="Quick navigation" className="mobile-tabs" ref={node => node?.toggleAttribute('inert', mobileOpen)}>
      {visible.map(({path: destination, mobileTitle, icon: Icon}) => mobileTitle &&
        <a key={destination} href={'#' + destination} aria-current={base === destination ? 'page' : undefined}
          onClick={() => { if (path === destination) primaryScroll.current?.scrollTo(0, 0) }}>
          <span><Icon size={21} aria-hidden="true" /></span>{mobileTitle}
        </a>)}
    </nav>}
    </div>
    <OverlayPresence>
      {settingsPage && <SettingsDialog initialPage={settingsPage} user={user} state={state} theme={theme} choose={choose}
        close={() => setSettingsPage(null)} />}
    </OverlayPresence>
  </div>
}
