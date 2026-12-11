import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { Bell, BookOpen, Check, ChevronRight, Layers, PanelLeft, X } from 'lucide-react'
import { can, repository, users, type State, type User } from '../core'
import { Buying } from '../buying/Buying'
import { Finance, Approvals, Admin } from '../management'
import { modules } from './modules'
import { Directory } from './Directory'
import { Inbox } from './Inbox'
import { ThemeToggle } from './ThemeToggle'
import { NavigationGroup } from './NavigationGroup'
import { useSidebarPreference } from './useSidebarPreference'
import { desktopNavigation, mobileNavigation, noSurfaces, useMotionClass } from './motion'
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
const route = () => window.location.hash.slice(1).replace(/^\/+/, '') || 'catalog'
function readUser() {
  try { return users.find(u=>u.id === sessionStorage.getItem(userKey)) || users[0] }
  catch { return users[0] }
}
function initials(name:string) { return name.split(' ').map(part=>part[0]).join('') }

function PersonaDialog({user, choose, close}: {user:User,choose:(u:User)=>void,close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current;d?.showModal();return ()=>d?.close()},[])
  return <dialog ref={ref} className="persona-dialog" aria-labelledby="persona-title" onCancel={close}>
    <header><div><h2 id="persona-title">Switch demo user</h2><p>Choose a perspective for this browser tab.</p></div><button className="icon-button" aria-label="Close user switcher" onClick={close}><X size={19}/></button></header>
    {users.map(u=><button key={u.id} className={'persona-row '+(u.id===user.id?'selected':'')} onClick={()=>choose(u)}>
      <span className={'avatar avatar-'+u.role}>{initials(u.name)}</span><span><strong>{u.name}</strong><small>{u.title}</small></span>
      {u.id===user.id && <Check size={19} className="persona-check"/>}
    </button>)}</dialog>
}
function landing(state:State, u:User) {
  if(u.role==='admin' && can(state,u.id,'admin')) return 'admin'
  if(u.role==='finance') {
    if(can(state,u.id,'finance')) return 'finance'
    if(can(state,u.id,'review')) return 'approvals'
  }
  return 'catalog'
}

export function App() {
  const state=useSyncExternalStore(repository.subscribe, repository.getSnapshot)
  const [user,setUser]=useState(readUser)
  const [path,setPath]=useState(route)
  const [switching,setSwitching]=useState(false)
  const isMobile = useSyncExternalStore(subscribeViewport, () => mobileViewport.matches)
  const [drawerOpen, openMobile] = useSidebarPreference(user.id, 'drawerOpen')
  const [compact, setCompact] = useSidebarPreference(user.id, 'compact')
  const mobileOpen = isMobile && drawerOpen
  const workspace = useRef<HTMLDivElement>(null)
  useMotionClass(workspace, 'compact', compact, isMobile ? noSurfaces : desktopNavigation)
  useMotionClass(workspace, 'nav-open', mobileOpen, isMobile ? mobileNavigation : noSurfaces)
  const profileLanding = useRef<string | null>(null)
  const mobileToggle=useRef<HTMLButtonElement>(null)
  const mobileClose=useRef<HTMLButtonElement>(null)
  const side=useRef<HTMLElement>(null)
  const toggleOrigin = useRef<{ x: number; y: number; time: number; mobile: boolean } | null>(null)
  const base=path.split('/')[0]
  const active=modules.find(m=>m.path===base)
  const allowed=!active?.permission || can(state,user.id,active.permission)
  const unread=state.notifications.filter(n=>n.userId===user.id && !n.read).length
  const visible=modules.filter(m=>!m.permission || can(state,user.id,m.permission))
  const groups = [...new Set(visible.map(m => m.group))].sort((a, b) => a.localeCompare(b, 'en'))
  const groupHome = (group: string) => visible.find(m => m.group === group && (m.path === 'finance' || m.path === 'catalog' || m.path === 'inbox'))
    ?? visible.find(m => m.group === group)!
  const PageIcon = active && allowed ? active.icon : BookOpen
  const pageTitle=active && allowed ? active.title : base==='guide' ? 'Demo guide' : 'Workspace'
  useEffect(()=>{
    const changed = () => {
      const next = route()
      if (mobileViewport.matches && profileLanding.current !== next) openMobile(false)
      profileLanding.current = null
      toggleOrigin.current = null
      setPath(next)
      window.scrollTo(0,0)
    }
    window.addEventListener('hashchange',changed)
    return ()=>window.removeEventListener('hashchange',changed)
  },[openMobile])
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
    setSwitching(false)
    setUser(next)
    setPath(destination)
    if (profileLanding.current) window.location.hash = destination
  }
  const props={state,userId:user.id,navigate,path}
  return <div ref={workspace} className="workspace" onClickCapture={repeatToggle}>
    <a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus()}}>Skip to content</a>
    <div className="side-scrim" aria-hidden="true" onClick={()=>{openMobile(false);mobileToggle.current?.focus()}}/>
    <aside className="sidebar" ref={side} aria-label="Workspace sidebar"><nav className="area-rail" aria-label="Workspace areas">
      <div className="rail-brand"><img className="company-logo" src={import.meta.env.BASE_URL+'mark.svg'} alt="Company logo"/></div>
      {groups.map(group => {
        const home = groupHome(group)
        const Icon = home.icon
        return <a key={group} href={'#'+home.path} title={group} aria-label={'Open '+group+' area'}
          className={active?.group === group && allowed ? 'current-area' : undefined} onClick={dismissDrawer}>
          <Icon size={16} aria-hidden="true"/></a>
      })}
      <div className="rail-footer">
        <a href="#guide" title="Demo guide" aria-label="Demo guide" aria-current={base === 'guide' ? 'page' : undefined}
          className={base === 'guide' ? 'current-area' : undefined} onClick={dismissDrawer}>
          <BookOpen size={16} aria-hidden="true"/></a>
        <button type="button" className="rail-profile" title={user.name+' · '+user.title} aria-haspopup="dialog"
          aria-label={'Switch demo user, currently '+user.name} onClick={() => setSwitching(true)}>
          <span className={'avatar avatar-'+user.role} aria-hidden="true">{initials(user.name)}</span>
        </button>
      </div>
    </nav><div id="module-panel" className="nav-panel">
    <div className="brand">
      <strong className="workspace-name">Demo Workspace</strong>
      <button ref={mobileClose} className="mobile-close" aria-label="Close navigation" onClick={event => clickToggle(event, true)}><X size={18}/></button>
    </div>
    <nav aria-label="Primary navigation">{groups.map(group =>
      <NavigationGroup key={user.id + group} group={group} userId={user.id} items={visible.filter(m => m.group === group)}
        active={base} unread={unread} onNavigate={dismissDrawer}/>)}</nav>
    </div></aside>
    <div className="work-body"><header className="topbar">
      <div className="content-column topbar-controls">
        <button ref={mobileToggle} className="icon-button mobile-toggle" aria-label="Open navigation" aria-expanded={mobileOpen} title="Open navigation" onClick={event => clickToggle(event, true)}>
          <img className="company-logo" src={import.meta.env.BASE_URL+'mark.svg'} alt=""/>
        </button>
        <button className="icon-button rail-toggle" aria-expanded={!compact} aria-controls="module-panel" title="Toggle sidebar size" aria-label="Toggle sidebar size" onClick={event => clickToggle(event, false)}><PanelLeft size={18}/></button>
        <div className="breadcrumb"><span><Layers size={14} aria-hidden="true"/><span className="icon-label">{active && allowed ? active.group : 'Workspace'}</span></span>
          <ChevronRight className="crumb-separator" size={12} aria-hidden="true"/><strong><PageIcon size={14} aria-hidden="true"/><span>{pageTitle}</span></strong></div>
        <div className="top-actions"><ThemeToggle/><button className="bell-button icon-button" aria-current={base === 'inbox' ? 'page' : undefined} aria-label={'Notifications, '+unread+' unread'} onClick={()=>navigate('inbox')}><Bell size={19}/>{unread>0 && <i/>}</button></div>
      </div>
    </header><main className="content-column" id="main-content" tabIndex={-1} key={user.id+'-'+base}>
      {!allowed ? <section className="blank"><h1>Access restricted</h1><p>Your administrator manages access to this view.</p><button className="shell-button" onClick={()=>navigate(landing(state,user))}>Open my workspace</button></section> :
      base==='catalog' || base==='orders' ? <Buying {...props} page={base}/> : base==='suppliers' ? <Directory {...props}/> : base==='inbox'?<Inbox {...props}/> :
      base==='finance'?<Finance {...props}/> : base==='approvals'?<Approvals {...props}/> : base==='admin'?<Admin {...props}/> : base==='guide'?<Guide/> :
      <section className="blank"><h1>Page unavailable</h1><a href="#catalog">Open material sourcing</a></section>}
    </main></div>
    {switching && <PersonaDialog user={user} choose={choose} close={()=>setSwitching(false)}/>}
  </div>
}
