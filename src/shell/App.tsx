import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeftRight, Bell, BookOpen, Check, ChevronRight, Factory, Menu, PanelLeft, UserRound, X } from 'lucide-react'
import { can, repository, users, type State, type User } from '../core'
import { Buying } from '../buying/Buying'
import { Finance, Approvals, Admin } from '../management'
import { modules } from './modules'
import { Directory } from './Directory'
import { Inbox } from './Inbox'
import { Guide } from './Guide'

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
  const [mobileOpen,openMobile]=useState(false)
  const [compact,setCompact]=useState(false)
  const mobileToggle=useRef<HTMLButtonElement>(null)
  const mobileClose=useRef<HTMLButtonElement>(null)
  const side=useRef<HTMLElement>(null)
  const base=path.split('/')[0]
  const active=modules.find(m=>m.path===base)
  const allowed=!active?.permission || can(state,user.id,active.permission)
  const unread=state.notifications.filter(n=>n.userId===user.id && !n.read).length
  const visible=modules.filter(m=>!m.permission || can(state,user.id,m.permission))
  const groups=[...new Set(visible.map(m=>m.group))]
  const pageTitle=active && allowed ? active.title : base==='guide' ? 'Demo guide' : 'Workspace'
  useEffect(()=>{
    const changed=()=>{setPath(route());openMobile(false);window.scrollTo(0,0)}
    window.addEventListener('hashchange',changed)
    return ()=>window.removeEventListener('hashchange',changed)
  },[])
  useEffect(()=>{document.title=pageTitle+' · Forgeworks'},[pageTitle])
  useEffect(()=>{
    if(!mobileOpen) return
    mobileClose.current?.focus()
    const stop=(event:KeyboardEvent)=>{
      if(event.key==='Escape') {openMobile(false);mobileToggle.current?.focus()}
      if(event.key==='Tab' && side.current) {
        const items=Array.from(side.current.querySelectorAll<HTMLElement>('a,button')).filter(el=>el.offsetParent!==null)
        if(event.shiftKey && document.activeElement===items[0]) {event.preventDefault();items.at(-1)?.focus()}
        else if(!event.shiftKey && document.activeElement===items.at(-1)) {event.preventDefault();items[0]?.focus()}
      }
    }
    document.addEventListener('keydown',stop)
    return ()=>document.removeEventListener('keydown',stop)
  },[mobileOpen])
  function navigate(next:string) {
    openMobile(false)
    if(route()===next) setPath(next)
    else window.location.hash=next
  }
  function choose(next:User) {
    try { sessionStorage.setItem(userKey,next.id) } catch { /* This tab retains the choice in memory. */ }
    setSwitching(false);openMobile(false);setUser(next);navigate(landing(state,next))
  }
  const props={state,userId:user.id,navigate,path}
  const navLink=(url:string,title:string,Icon:typeof BookOpen,count=0)=><a key={url} href={'#'+url} title={title} aria-label={title} aria-current={url===base?'page':undefined}
    className={'nav-link '+(url===base?'active':'')} onClick={()=>openMobile(false)}><Icon size={19} strokeWidth={1.7}/><span>{title}</span>{count>0 && <b>{count}</b>}</a>
  return <div className={'workspace '+(compact?'compact ':'')+(mobileOpen?'nav-open':'')}>
    <a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus()}}>Skip to content</a>
    {mobileOpen && <div className="side-scrim" onClick={()=>{openMobile(false);mobileToggle.current?.focus()}}/>}
    <aside className="sidebar" ref={side} aria-label="Workspace sidebar"><div className="brand">
      <img src={import.meta.env.BASE_URL+'mark.svg'} alt=""/><span>Forgeworks</span><button ref={mobileClose} className="mobile-close" aria-label="Close navigation" onClick={()=>{openMobile(false);mobileToggle.current?.focus()}}><X/></button>
    </div><div className="organization" title="Lakefront Manufacturing"><div className="plant-icon"><Factory size={20}/></div><div><strong>Lakefront Mfg.</strong><small>Company workspace</small></div></div>
    <nav aria-label="Primary navigation">{groups.map(group=><section className="nav-group" key={group}><h2>{group}</h2>{visible.filter(m=>m.group===group).map(m=>navLink(m.path,m.title,m.icon,m.path==='inbox'?unread:0))}</section>)}</nav>
    <div className="sidebar-footer">{navLink('guide','Demo guide',BookOpen)}
    <button className="profile" onClick={()=>setSwitching(true)} aria-label={'Switch demo user, currently '+user.name}>
      <span className={'avatar avatar-'+user.role}>{initials(user.name)}</span><span className="profile-name"><strong>{user.name}</strong><small>{user.title}</small></span><ArrowLeftRight className="profile-switch" size={16}/>
    </button></div></aside>
    <div className="work-body"><header className="topbar">
      <button ref={mobileToggle} className="icon-button mobile-toggle" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={()=>openMobile(true)}><Menu size={21}/></button>
      <button className="icon-button rail-toggle" title="Toggle sidebar size" aria-label="Toggle sidebar size" onClick={()=>setCompact(!compact)}><PanelLeft size={18}/></button>
      <div className="breadcrumb"><span>{active && allowed ? active.group : 'Workspace'}</span><ChevronRight size={14}/><strong>{pageTitle}</strong></div>
      <div className="top-actions"><span className="demo-label"><i/>Demo workspace</span><button className="bell-button icon-button" aria-label={'Notifications, '+unread+' unread'} onClick={()=>navigate('inbox')}><Bell size={19}/>{unread>0 && <i/>}</button>
      <button className="switch-button" onClick={()=>setSwitching(true)}><UserRound size={16}/><span>Switch user</span></button></div>
    </header><main id="main-content" tabIndex={-1} key={user.id+'-'+base}>
      {!allowed ? <section className="blank"><h1>Access restricted</h1><p>Your administrator manages access to this view.</p><button className="shell-button" onClick={()=>navigate(landing(state,user))}>Open my workspace</button></section> :
      base==='catalog' || base==='orders' ? <Buying {...props} page={base}/> : base==='suppliers' ? <Directory {...props}/> : base==='inbox'?<Inbox {...props}/> :
      base==='finance'?<Finance {...props}/> : base==='approvals'?<Approvals {...props}/> : base==='admin'?<Admin {...props}/> : base==='guide'?<Guide/> :
      <section className="blank"><h1>Page unavailable</h1><a href="#catalog">Open material sourcing</a></section>}
    </main></div>
    {switching && <PersonaDialog user={user} choose={choose} close={()=>setSwitching(false)}/>}
  </div>
}
