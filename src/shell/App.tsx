import { Button, IconButton } from '../design/controls'
import { Card } from '../design/patterns'
import { demoUserKey as userKey } from '../demoSession'
import { OverlayPresence } from './OverlayPresence'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type RefObject } from 'react'
import { Bell, BookOpen, ChevronRight, ChevronUp, X } from 'lucide-react'
import { useDelegationExpiry } from './useDelegationExpiry'
import { accentPalette } from './accentPalette'
import { normalizeHex, activeDelegation, modelPermissions, can, permissionSource, repository, workspaceUsers, type State, type User } from '../core'
import { Buying } from '../buying/Buying'
import { Finance, Approvals } from '../management'
import { canOpenModule, modules, preferredHome, workspacePath } from './modules'
import { Directory } from './Directory'
import { createNotificationFeed, Inbox, Relay, type InboxProps } from './Inbox'
import { startRelay } from './relayClient'
import { NotificationStack } from './NotificationStack'
import { AccountMenu } from './AccountMenu'
import { AgentIcon } from './AgentIcon'
import { AgentLabel } from './AgentLabel'
import { AgentToolbar, useAgentTabs } from './AgentTabs'
import { AgentComposer } from './AgentComposer'
import { compareNames } from './compareNames'
import { PresenceProvider } from './Presence'
import { UserAvatar } from './UserAvatar'
import type { SettingsProps } from './SettingsDialog'
import { SettingsOverlay } from './SettingsOverlay'
import { useFocusModality } from '../design/focus'
import { useFieldCaret } from './useFieldCaret'
import { useDensity } from './useDensity'
import { useTheme } from './useTheme'
import { NavigationGroup } from './NavigationGroup'
import { ShortcutContext, useDashboardShortcuts, useKeyBindings } from './KeyBindings'
import { WorkspaceTooltip } from './WorkspaceTooltip'
import { useDrawerOpen, useSidebarSize, type SidebarSize } from './useSidebarPreference'
import { useSidebarSelection } from './useSidebarSelection'
import { SidebarResizer } from './SidebarResizer'
import { desktopLayout, mobileLayout, useMotionClasses } from './motion'
import { ViewTabsHost, observeHeight } from './ViewTabs'
import { Guide } from './Guide'

const workspaceLabel = 'Demo Workspace'
const mobileViewport = window.matchMedia('(max-width:760px)')
// Leave room for the primary view between the expanded sidebar and a side pane.
const narrowViewport = window.matchMedia('(max-width:1084px)')
// Remember the page beneath a guide, inbox or conversation until the user returns.
const isSecondaryPage = (path: string) => path === 'guide' || path === 'inbox' || path.startsWith('relay/')
function subscribeViewport(update: () => void) {
  mobileViewport.addEventListener('change', update)
  narrowViewport.addEventListener('change', update)
  return () => {
    mobileViewport.removeEventListener('change', update)
    narrowViewport.removeEventListener('change', update)
  }
}

const route = () => workspacePath(window.location.hash.slice(1).replace(/^\/+/, ''))
function readUser() {
  const { users } = repository.getSnapshot()
  try {
    const id = sessionStorage.getItem(userKey)
    return users.find(user => user.id === id) ?? users[0]
  } catch { return users[0] }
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

// The shell needs account, access and branding data. Each mounted workspace
// view subscribes separately to its own collections. A notice never invalidates
// the rest of the page, even if it came from another tab.
function snapshotFor(...fields: (keyof State)[]) {
  let last: State
  return () => {
    const next = repository.getSnapshot()
    if (!last || (last !== next && fields.some(key => next[key] !== last[key]))) last = next
    return last
  }
}
const getShellSnapshot = snapshotFor('users', 'grants', 'defaultRoles', 'customRoles', 'delegation', 'accent', 'workspaceModel', 'agentChats')

const WorkspaceView = memo(function WorkspaceView({access, path, userId, navigate, noticeVisit}: {
  access: State
  path: string
  userId: string
  navigate: (path: string) => void
  noticeVisit: number
}) {
  const [page, id] = path.split('/')
  const read = useMemo(() => {
    if (page === 'finance') return snapshotFor('orders', 'financing')
    if (page === 'suppliers' || (page === 'catalog' && id)) return snapshotFor('preferred')
    return snapshotFor('orders')
  }, [page, id])
  const {orders, financing, preferred} = useSyncExternalStore(repository.subscribe, read)
  const props = {state: {...access, orders, financing, preferred}, path, userId, navigate}
  if (page === 'catalog' || page === 'orders') return <Buying {...props} page={page}/>
  if (page === 'suppliers') return <Directory {...props}/>
  if (page === 'finance') return <Finance {...props} noticeVisit={noticeVisit}/>
  return <Approvals {...props} noticeVisit={noticeVisit}/>
})

const NotificationBell = memo(function NotificationBell({bell, feed, shortcut, mobile, showingInbox, panelOpen, toggle}: {
  bell: RefObject<HTMLButtonElement>
  feed: InboxProps['feed']
  shortcut?: string
  mobile: boolean
  showingInbox: boolean
  panelOpen: boolean
  toggle: (keyboard: boolean) => void
}) {
  const unread = useSyncExternalStore(repository.subscribe, feed.unreadCount)
  return <button ref={bell} className="bell-button icon-button" aria-keyshortcuts={shortcut} data-tooltip="left"
    data-tooltip-label={panelOpen ? 'Close notifications' : 'Notifications'}
    aria-current={showingInbox ? 'page' : undefined}
    aria-expanded={mobile ? undefined : panelOpen} aria-controls={mobile ? undefined : 'notification-panel'}
    aria-label={showingInbox ? 'Close notifications' : 'Notifications, '+unread+' unread'}
    onClick={event => toggle(event.isTrusted && event.detail === 0)}>
    <span className="bell-symbol" aria-hidden="true"><Bell/>{unread > 0 && <i/>}</span>
    {mobile ? <X className="bell-close" aria-hidden="true"/> : <ChevronUp className="bell-close" aria-hidden="true"/>}
  </button>
})

const NotificationPanel = memo(function NotificationPanel({panelOpen, bell, focusInbox, inboxProps}: {
  panelOpen: boolean
  bell: RefObject<HTMLButtonElement>
  focusInbox: MutableRefObject<boolean>
  inboxProps: InboxProps
}) {
  const ref = useRef<HTMLElement>(null)
  const [panelPresent, setPanelPresent] = useState(false)
  useLayoutEffect(() => { ref.current?.toggleAttribute('inert', !panelOpen) }, [panelOpen])
  useEffect(() => {
    const panel = ref.current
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
  }, [panelOpen, bell, focusInbox])
  return <aside id="notification-panel" className="side-pane inbox-panel" aria-label="Notifications" ref={ref}>
    {(panelOpen || panelPresent) && <Inbox key={inboxProps.userId} {...inboxProps} panel />}
  </aside>
})

const AgentPanel = memo(function AgentPanel({state, userId, open, close, openSkills}: {
  openSkills: () => void
  state: State
  userId: string
  open: boolean
  close: () => void
}) {
  const ref = useRef<HTMLElement>(null)
  // Don't mount the extra editor on every desktop route. Once opened, keep
  // the draft, selection and native undo history across pane toggles.
  const [started, setStarted] = useState(open)
  useLayoutEffect(() => { ref.current?.toggleAttribute('inert', !open) }, [open])
  useEffect(() => { if (open) setStarted(true) }, [open])
  return <aside id="agent-panel" className="side-pane agent-panel" aria-label="Agent" ref={ref}>
    <header>
      <h2>New chat</h2>
      <IconButton icon={X} className="ml-auto" label="Close Agent" onClick={close}/>
    </header>
    <div className="overlay-scroll">
      {(open || started) && <AgentComposer state={state} userId={userId} pane openSkills={openSkills} />}
    </div>
  </aside>
})

const AgentButton = memo(function AgentButton({agentButton, agentOpen, shortcut, toggle}: {
  agentButton: RefObject<HTMLButtonElement>
  agentOpen: boolean
  shortcut?: string
  toggle: () => void
}) {
  return <button ref={agentButton} type="button" className="agent-button" aria-keyshortcuts={shortcut} aria-controls="agent-panel"
    data-tooltip="left" data-tooltip-label={agentOpen ? 'Close Agent' : 'New chat'}
    aria-expanded={agentOpen} onClick={toggle}>
    <AgentIcon aria-hidden="true"/><AgentLabel/>
  </button>
})

export function App() {
  const snapshot = useSyncExternalStore(repository.subscribe, getShellSnapshot)
  useDelegationExpiry(snapshot.delegation)
  // Timer boundaries must invalidate permission-dependent views even without a storage event.
  const delegation = activeDelegation(snapshot)
  const state = useMemo(() => delegation === snapshot.delegation ? snapshot : {...snapshot, delegation}, [snapshot, delegation])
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
  const [selectedUser,setUser]=useState(readUser)
  const user = state.users.find(person => person.id === selectedUser.id) ?? selectedUser
  useLayoutEffect(() => startRelay(user.id), [user.id])
  const [path,setPath]=useState(() => route() || landing(state, user))
  const theme = useTheme()
  const density = useDensity(user.id)
  useFocusModality()
  useFieldCaret()
  const [settingsPage, setSettingsPage] = useState<SettingsProps['initialPage'] | null>(null)
  const isMobile = useSyncExternalStore(subscribeViewport, () => mobileViewport.matches)
  const narrow = useSyncExternalStore(subscribeViewport, () => narrowViewport.matches)
  const visible = useMemo(() => modules.filter(item => canOpenModule(state, user.id, item)), [state, user.id])
  const agentAccess = visible.some(item => item.path === 'agent')
  const [agentRequested, setAgentOpen] = useState(false)
  const agentOpen = agentAccess && agentRequested
  useLayoutEffect(() => {
    if (!agentAccess) setAgentOpen(false)
  }, [agentAccess])
  const agentButton = useRef<HTMLButtonElement>(null)
  const toggleAgent = useCallback(() => setAgentOpen(open => !open), [])
  const closeAgent = useCallback(() => {
    setAgentOpen(false)
    agentButton.current?.focus({preventScroll:true})
  }, [])
  // A bookmarked desktop inbox starts at its final width on the first paint.
  const [inboxOpen, setInboxOpen] = useState(() => path === 'inbox' && !isMobile)
  const [inboxOrigin, setInboxOrigin] = useState<string | null>(null)
  // Returning from the mobile inbox restores scroll once. Clearing the background
  // route must not trigger a second layout pass that scrolls the page back to zero.
  const inboxPosition = useRef<{path: string; top: number}>()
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
  const shortcuts = useKeyBindings(user.id, isMobile, agentAccess)
  const {bindings} = shortcuts
  const settingsPosition = useRef<number>()
  const openSettings = useCallback((page: SettingsProps['initialPage']) => {
    if (mobileViewport.matches) settingsPosition.current ??= window.scrollY
    setSettingsPage(page)
  }, [])
  const openSkills = useCallback(() => openSettings('Skills'), [openSettings])
  const openPreferences = useCallback(() => openSettings('General'), [openSettings])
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
    if (isMobile) return openMobile(open => !open)
    if (dragCompact === null) resizeSidebar(railOnly ? 'full' : 'compact')
  }, [isMobile, openMobile, dragCompact, railOnly, resizeSidebar])
  const primaryScroll = useRef<HTMLDivElement>(null)
  const [tabsHost, setTabsHost] = useState<HTMLDivElement | null>(null)
  const header = useRef<HTMLElement>(null)
  const getScroll = useCallback(() => isMobile ? document.documentElement : primaryScroll.current, [isMobile])
  const tabsLayout = useMemo(() => ({host: tabsHost, getScroll}), [tabsHost, getScroll])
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
    side.current?.toggleAttribute('inert', isMobile && !mobileOpen)
    primaryScroll.current?.toggleAttribute('inert', mobileOpen)
    bell.current?.toggleAttribute('inert', mobileOpen)
  }, [isMobile,mobileOpen])
  const primaryPosition = useRef<{path: string; userId: string; top: number} | null>(null)
  const profileLanding = useRef<string | null>(null)
  const mobileToggle=useRef<HTMLButtonElement>(null)
  const side=useRef<HTMLElement>(null)
  const base=path.split('/')[0]
  useSidebarSelection(side, base, isMobile ? 'mobile' : railOnly ? 'compact' : 'expanded', user.id)
  const active=modules.find(m=>m.path===base)
  // Keep the mobile page mounted behind Notifications, including its selected pills and filters.
  const showingInbox = base === 'inbox'
  const viewPath = showingInbox && inboxOrigin ? inboxOrigin : path
  const viewBase = viewPath.split('/')[0]
  const agentView = viewBase === 'agent' && agentAccess
  const history = useMemo(() => {
    if (!agentAccess || !state.agentChats.length) return
    const allowed = modelPermissions.filter(permission => can(state, user.id, permission))
    return state.agentChats.filter(chat => chat.userId === user.id && allowed.includes(chat.permission ?? 'codenameModel'))
  }, [agentAccess, state, user.id])
  const chats = useAgentTabs(user.id, history)
  useLayoutEffect(() => {
    if (agentView) primaryScroll.current?.scrollTo(0, 0)
  }, [agentView, chats.active])
  const view = showingInbox ? modules.find(m => m.path === viewBase) : active
  const allowed = viewBase === 'admin' ? can(state, user.id, 'admin') : !view || visible.includes(view)
  // Only an active conversation needs a keyboard-sized frame. Notifications can
  // cover a mounted conversation without inheriting its scroll lock.
  const relayRoute = viewBase === 'relay' ? viewPath.slice('relay/'.length) : ''
  const chatFrame = allowed && !showingInbox && (agentView || Boolean(relayRoute))
  const pageScroll = isMobile && !chatFrame
  useLayoutEffect(() => {
    if (!pageScroll || !header.current) return
    return observeHeight(header.current, document.documentElement, '--mobile-header-height')
  }, [pageScroll])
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
    openSettings('Users')
  }, [base, allowed, state, user, openSettings])
  const groups = useMemo(() => {
    const names = [...new Set(visible.flatMap(m => m.group ? [m.group] : []))]
    const sorted: (string | null)[] = names.sort((a, b) => a.localeCompare(b, 'en'))
    if (visible.some(item => item.group === null)) sorted.unshift(null)
    return sorted.map(group => ({group, items: visible.filter(m => m.group === group)}))
  }, [visible])
  const workspaceName = <strong className="workspace-name">{workspaceLabel}</strong>
  const pageTitle=active && allowed ? active.title : base==='guide' ? 'Demo guide' : 'Workspace'
  useEffect(()=>{
    const changed = () => {
      const next = route() || landing(repository.getSnapshot(), user)
      if (mobileViewport.matches && isSecondaryPage(next) && !isSecondaryPage(path)) {
        primaryPosition.current = {path, userId: user.id, top: getScroll()?.scrollTop ?? 0}
      }
      if (mobileViewport.matches && profileLanding.current !== next) openMobile(false)
      profileLanding.current = null
      setPath(next)
    }
    window.addEventListener('hashchange',changed)
    return ()=>window.removeEventListener('hashchange',changed)
  },[openMobile, user, path, getScroll])
  useLayoutEffect(() => {
    // A route or profile change supersedes any pending return from Settings.
    settingsPosition.current = undefined
    const previous = primaryPosition.current
    const returning = mobileViewport.matches && previous?.path === path && previous.userId === user.id
    const origin = inboxPosition.current?.path === path && !noticeDestination.current ? inboxPosition.current : null
    getScroll()?.scrollTo(0, origin?.top ?? (returning ? previous.top : 0))
    if (inboxPosition.current && path !== 'inbox') {
      inboxPosition.current = undefined
      setInboxOrigin(null)
    }
    if (noticeDestination.current === path) {
      document.getElementById('main-content')?.focus({preventScroll: true})
      noticeDestination.current = null
    }
    if (!isSecondaryPage(path)) primaryPosition.current = null
  }, [path, user.id, noticeVisit, getScroll])
  useEffect(()=>{document.title=pageTitle+' · '+workspaceLabel},[pageTitle])
  useEffect(()=>{
    if(!mobileOpen) return
    const toggle = mobileToggle.current
    if (!toggle) return
    toggle.focus({preventScroll:true})
    const stop=(event:KeyboardEvent)=>{
      if (event.target !== toggle && !side.current?.contains(event.target as Node)) return
      if(event.key==='Escape') {openMobile(false);toggle.focus({preventScroll:true})}
      if(event.key==='Tab' && side.current) {
        const links=Array.from(side.current.querySelectorAll<HTMLElement>('a[href],button:enabled'))
          .filter(el => el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[inert]') && getComputedStyle(el).visibility === 'visible')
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
  const dismissDrawer = useCallback(() => {
    if (mobileViewport.matches) openMobile(false)
  }, [openMobile])
  const navigate = useCallback((next: string) => {
    dismissDrawer()
    if(route()===next) setPath(next)
    else window.location.hash=next
  }, [dismissDrawer])
  const toggleNotifications = useCallback((keyboard: boolean) => {
    if (!isMobile) {
      focusInbox.current = !panelOpen && keyboard
      setInboxOpen(open => !open)
      return
    }
    dismissDrawer()
    if (showingInbox) {
      // Only pop a history entry created by this bell. Bookmarks have no return page.
      if (inboxOrigin) window.history.back()
      else navigate(landing(state, user, true))
      return
    }
    inboxPosition.current = {path, top: getScroll()?.scrollTop ?? 0}
    window.history.pushState(null, '', '#inbox')
    setInboxOrigin(path)
    setPath('inbox')
  }, [isMobile, panelOpen, showingInbox, inboxOrigin, navigate, dismissDrawer, state, user, path, getScroll])
  useDashboardShortcuts(workspace, shortcuts, openPreferences, toggleSidebar, navigate, toggleNotifications)
  function choose(next:User) {
    try { sessionStorage.setItem(userKey,next.id) } catch { /* This tab retains the choice in memory. */ }
    const destination = landing(state,next)
    if (next.id === user.id) dismissDrawer()
    profileLanding.current = route() === destination ? null : destination
    setSettingsPage(null)
    setAgentOpen(false)
    setInboxOpen(false)
    inboxPosition.current = undefined
    setInboxOrigin(null)
    setUser(next)
    setPath(destination)
    if (profileLanding.current) window.location.hash = destination
  }
  const currentView = useRef(viewPath)
  useLayoutEffect(() => { currentView.current = viewPath }, [viewPath])
  const feed = useMemo(() => createNotificationFeed(user.id), [user.id])
  const messages = useMemo(() => createNotificationFeed(user.id, 'messages'), [user.id])
  const alerts = useMemo(() => isMobile ? createNotificationFeed(user.id, 'all') : messages, [isMobile, messages, user.id])
  const inboxProps = useMemo(() => ({
    state, feed,
    userId: user.id,
    navigate: (next: string) => {
      // View is an explicit navigation. Use each dialog's normal cancellation
      // path so a confirmation is never accepted by following a notification.
      for (const dialog of [...document.querySelectorAll('dialog[open]')].reverse()) {
        dialog.dispatchEvent(new Event('cancel', {cancelable:true}))
      }
      setSettingsPage(null)
      if (next !== 'relay' && !next.startsWith('relay/')) setInboxOpen(false)
      noticeDestination.current = next
      // Reopen the original queue even when a different pill is active on this same URL.
      if (next === currentView.current) setNoticeVisit(value => value + 1)
      navigate(next)
    },
    openSettings: (page: 'Profile') => {
      setInboxOpen(false)
      openSettings(page)
    },
  }), [state, feed, user.id, navigate, openSettings])
  if (!state.grants[user.id]) {
    return <main className="profile-picker page-scroll">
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
  const navigation = <>
    <div className="side-scrim" aria-hidden="true" onClick={()=>{openMobile(false);mobileToggle.current?.focus()}}/>
    <aside id="workspace-sidebar" className="sidebar" ref={side} aria-label="Workspace sidebar"><nav className="area-rail overlay-scroll" aria-label="Workspace areas">
      <div className="rail-brand"><span className="company-logo" role="img" aria-label="Company logo"/></div>
      <div className="rail-modules" ref={node => node?.toggleAttribute('inert', !railOnly || isMobile)}>
        {/* Recreate the portal target when access changes so new groups keep alphabetical order. */}
        <div key={groups.map(item => item.group).join(':')} ref={setRailHost} />
      </div>
      <div className="rail-footer">
        <a href="#guide" aria-keyshortcuts={bindings.guide} data-tooltip="right" aria-label="Demo guide" aria-current={base === 'guide' ? 'page' : undefined}
          className="guide-link" onClick={dismissDrawer}>
          <BookOpen size={16} aria-hidden="true"/></a>
        <AccountMenu key={user.id} available={!isMobile || mobileOpen} user={user} admin={can(state, user.id, 'admin')} openSettings={openSettings} />
      </div>
    </nav><div id="module-panel" className="nav-panel overlay-scroll"
      ref={node => node?.toggleAttribute('inert', !isMobile && railOnly)}>
    <nav className={isMobile ? undefined : "overlay-scroll"} aria-label="Primary navigation">{groups.map(({group, items}) =>
      <NavigationGroup key={user.id + ':' + group} group={group} userId={user.id} items={items}
        mobile={isMobile} messageCount={messages.unreadCount} railHost={railHost} active={items.some(item => item.path === base) ? base : ''} onNavigate={dismissDrawer}/>)}</nav>
    </div></aside>
  </>
  const topbar = <header ref={header} className="topbar">
      <div className="content-column topbar-controls">
        {isMobile && <button ref={mobileToggle} className="mobile-toggle" aria-controls="workspace-sidebar" aria-keyshortcuts={bindings.sidebar}
          aria-label={mobileOpen ? 'Close navigation' : 'Open navigation for ' + workspaceLabel} aria-expanded={mobileOpen}
          onClick={toggleSidebar}>
          <span className="company-logo" aria-hidden="true"/>
          {workspaceName}
          <span className="menu-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor">
              <rect width="8" height="8" rx="1.6"/><rect x="12" width="8" height="8" rx="1.6"/>
              <rect y="12" width="8" height="8" rx="1.6"/><rect x="12" y="12" width="8" height="8" rx="1.6"/>
            </svg>
          </span>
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
        <NotificationBell bell={bell} feed={feed} shortcut={bindings.notifications}
          mobile={isMobile} showingInbox={showingInbox} panelOpen={panelOpen} toggle={toggleNotifications}/>
      </div>
      {isMobile && agentView && !showingInbox && <div className="content-column mobile-chat-bar"
        ref={node => node?.toggleAttribute('inert', mobileOpen)}>
        <AgentToolbar chats={chats}/>
      </div>}
    </header>
  return <PresenceProvider userId={user.id}><ShortcutContext.Provider value={bindings}><div ref={workspace} className="workspace">
    <a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus()}}>Skip to content</a>
    {!isMobile && navigation}
    {!isMobile && <section aria-label="Workspace layout">
      <SidebarResizer key={'resize:' + user.id} tabs={visible.map(item => item.path).join()} density={density.choice}
        size={forcedRail ? 'compact' : sidebarSize} lastWidth={lastWidth} shortcut={bindings.sidebar} preview={previewSidebar} resize={resizeSidebar} toggle={toggleSidebar}/>
      <div className="desktop-brand">{workspaceName}</div>
    </section>}
    {!isMobile && <WorkspaceTooltip key={[user.id, path, railOnly].join(':')} root={workspace} assigned={shortcuts.assigned} />}
    {!isMobile && <NotificationStack key={'bell:' + user.id} {...inboxProps}
      mobile={false} bell={bell} hideNotifications={panelOpen || showingInbox} />}
    <NotificationStack key={'alerts:' + user.id + isMobile} {...inboxProps} feed={alerts}
      mobile={isMobile} hideNotifications={showingInbox} />
    {!isMobile && <NotificationPanel panelOpen={panelOpen} bell={bell} focusInbox={focusInbox} inboxProps={inboxProps}/>}
    {!isMobile && agentAccess && <AgentPanel key={'agent:' + user.id} state={state} userId={user.id} open={agentOpen} close={closeAgent} openSkills={openSkills}/>}
    <div className={pageScroll ? "work-body page-scroll" : "work-body"}>
    {isMobile ? <div className="mobile-header">{navigation}{topbar}</div> : topbar}
    <div className="primary-scroll" ref={primaryScroll}>
    <div className="view-bar" hidden={showingInbox} ref={setTabsHost} />
    <ViewTabsHost.Provider value={tabsLayout}>
    <main className="content-column" hidden={showingInbox} id={showingInbox ? undefined : 'main-content'} tabIndex={-1} key={user.id}>
      {agentView && allowed && <h1 className="sr-only">Agent</h1>}
      {!allowed ? <Card className="blank"><h1>Access restricted</h1><p>Your administrator manages access to this view.</p><Button variant="outline" onClick={()=>navigate(landing(state,user))}>Open my workspace</Button></Card> :
      ['catalog', 'orders', 'suppliers', 'finance', 'approvals'].includes(viewBase) ?
        <WorkspaceView access={state} userId={user.id} path={viewPath} navigate={navigate} noticeVisit={noticeVisit}/> :
      viewBase==='guide'?<Guide/> :
      viewBase==='relay' ? <Relay {...inboxProps} paneOpen={sidePaneOpen} feed={messages} mobile={isMobile} messageId={relayRoute}/> :
      agentView ? <section className="agent-chat" aria-label="Agent">
        <AgentComposer state={state} userId={user.id} chat={chats.current}
          mobile={isMobile} openSkills={openSkills}/>
      </section> :
      viewBase==='inbox' ? null : <Card className="blank"><h1>Page unavailable</h1><a href="#catalog">Open material sourcing</a></Card>}
    </main></ViewTabsHost.Provider>
    {showingInbox && <main id="main-content" tabIndex={-1} className="content-column">
      <Inbox {...inboxProps}/>
    </main>}
    </div>
    </div>
    {!isMobile && agentAccess && <AgentButton agentButton={agentButton} agentOpen={agentOpen}
      shortcut={bindings.agent} toggle={toggleAgent}/>}
    <OverlayPresence onExited={() => {
      // The original document regains its height only after the modal fades out.
      if (isMobile && settingsPosition.current !== undefined) window.scrollTo(0, settingsPosition.current)
      settingsPosition.current = undefined
    }}>
      {settingsPage && <SettingsOverlay shortcuts={shortcuts} mobile={isMobile} initialPage={settingsPage} user={user} state={state} theme={theme} density={density} choose={choose}
        close={() => {
          if (isMobile && settingsPage !== 'Skills') openMobile(true)
          setSettingsPage(null)
        }} />}
    </OverlayPresence>
  </div></ShortcutContext.Provider></PresenceProvider>
}
