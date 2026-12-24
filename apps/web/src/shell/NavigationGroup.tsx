import { memo, Fragment, useId, useMemo, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'
import { moduleNavigation, useMotionClasses } from './motion'
import { subscribeRelay } from '../modules/relay/feed'
import { AgentLabel } from '../modules/agent/workspace'
import { useShortcut } from './KeyBindings'
import { registry, workspacePath, type WorkspaceModule } from './modules'
import { preference, usePreference } from './usePreference'
import { useNavigationReorder } from './useNavigationReorder'

const moduleNames = [...new Set(registry.flatMap(item => item.group ? [item.group] : []))]
  .sort((a, b) => a.localeCompare(b, 'en'))

function savedOrder(value: string, tabs: boolean): string[] {
  try {
    const saved: unknown = JSON.parse(value)
    if (!Array.isArray(saved)) return []
    const names = saved.filter((id): id is string => typeof id === 'string')
    return [...new Set(tabs ? names.map(workspacePath) : names)]
  } catch { return [] }
}

// Use the complete registry for storage. Permissions only filter the rendered rows.
function useNavigationOrder(userId: string, group?: string | null) {
  const key = 'codename.navigation.v1.' + userId + '.' + (group === undefined ? 'sidebar.groups' : group ?? 'Shortcuts')
  const [value, save] = usePreference(useMemo(() => preference(key, raw => raw ?? '[]'), [key]))
  const ids = useMemo(() => {
    const all = group === undefined ? moduleNames : registry.filter(item => item.group === group)
      .sort((a, b) => (a.defaultOrder ?? 0) - (b.defaultOrder ?? 0) || a.title.localeCompare(b.title, 'en'))
      .map(item => item.path)
    const saved = savedOrder(value, group !== undefined)
    return [...saved.filter(id => all.includes(id)), ...all.filter(id => !saved.includes(id))]
  }, [group, value])
  return {key, ids, save}
}

export function useNavigationGroups(userId: string, visible: WorkspaceModule[]) {
  const order = useNavigationOrder(userId)
  const groups = useMemo(() => [null, ...order.ids].flatMap(group => {
    const items = visible.filter(item => item.group === group)
    return items.length ? [{group, items}] : []
  }), [order.ids, visible])
  return {groups, order}
}

interface Props {
  userId: string
  messageCount: () => number
  active: string
  mobile: boolean
  railHost: HTMLDivElement | null
  onNavigate: () => void
}

function MessageCount({read}: {read: () => number}) {
  const count = useSyncExternalStore(subscribeRelay, read)
  return count > 0 ? <span className="message-count" role="status" aria-label={count + ' unread messages'}>{count}</span> : null
}

export function NavigationGroups({groups, order, ...props}: Props & ReturnType<typeof useNavigationGroups>) {
  // Standalone shortcuts stay above the movable sections, with their own tab order.
  const visible = groups.flatMap(({group}) => group === null ? [] : [group])
  const reorder = useNavigationReorder(order, visible)
  return <>
    {reorder.assist}
    <nav ref={reorder.list} className={props.mobile ? undefined : 'overlay-scroll'} aria-label="Primary navigation">
      {groups.map(({group, items}) => <Fragment key={group ?? ''}>
        <NavigationGroup {...props} group={group} items={items}
          active={items.some(item => item.path === props.active) ? props.active : ''}
          handle={group === null ? undefined : reorder.handle(group)}
          lifted={group === null ? undefined : reorder.lifted(group)}/>
        {group !== null && reorder.slot(group)}
      </Fragment>)}
    </nav>
  </>
}

type Reorder = ReturnType<typeof useNavigationReorder>
interface GroupProps extends Props {
  group: string | null
  items: WorkspaceModule[]
  handle?: ReturnType<Reorder['handle']>
  lifted?: ReturnType<Reorder['lifted']>
}

const NavigationGroup = memo(function NavigationGroup({group, userId, items, active, railHost, onNavigate, messageCount, mobile, handle, lifted}: GroupProps) {
  const messagesKey = useShortcut('messages')
  const agentKey = useShortcut('agent')
  const label = group ?? 'Shortcuts'
  const order = useNavigationOrder(userId, group)
  const [collapsed, setCollapsed] = usePreference(useMemo(() => preference(order.key + '.collapsed',
    value => group !== null && value === 'true'), [group, order.key]))
  const linksId = useId()
  const section = useRef<HTMLElement>(null)
  useMotionClasses(section, {'module-closed': collapsed}, moduleNavigation, '--disclosure-duration-ms')
  const tabs = order.ids.flatMap(path => items.filter(item => item.path === path))
  const reorder = useNavigationReorder<HTMLDivElement>(order, tabs.map(item => item.path), label, collapsed)

  // The rail uses this group's live order even when the expanded section is folded.
  const shortcuts = railHost && createPortal(
    <div className="rail-group" role="group" aria-label={label}>
      {tabs.map(({path, title, icon: Icon}) =>
        <a key={path} href={'#' + path} data-tooltip="right" aria-label={title} aria-keyshortcuts={path === 'relay' ? messagesKey : undefined}
          aria-current={active === path ? 'page' : undefined}>
          <Icon size={16} strokeWidth={1.7} aria-hidden="true"/>
          {path === 'relay' && <MessageCount read={messageCount}/>}
        </a>)}
    </div>, railHost)

  return <>{shortcuts}<section ref={section} className="nav-group" aria-label={label} role={group === null ? 'group' : undefined}
    data-nav-group={group ?? undefined} data-floating={lifted?.state} style={lifted?.style}>
    {group !== null && <h2><button type="button" className="nav-disclosure" aria-label={group} aria-expanded={!collapsed}
      aria-controls={linksId} aria-keyshortcuts={handle ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      {...handle} onClick={() => setCollapsed(value => !value)}>
      <span className="icon-label">{group}</span><ChevronRight size={12} aria-hidden="true"/>
    </button></h2>}
    {reorder.assist}
    <div className="nav-section-body" id={linksId} aria-hidden={collapsed}
      ref={node => node?.toggleAttribute('inert', collapsed)}>
    <div ref={reorder.list} className="nav-section-links">
    {tabs.map(({path, title, icon: Icon}) => {
      const lifted = reorder.lifted(path)
      const handle = reorder.handle(path)
      return <Fragment key={path}>
        {reorder.slot(path)}
      <a href={'#' + path} data-nav-path={path}
        aria-keyshortcuts={path === 'relay' ? messagesKey : mobile && path === 'agent' ? agentKey : undefined}
        style={lifted?.style}
        className={'nav-link' + (active === path ? ' active' : '') + (lifted ? ' floating ' + lifted.state : '')}
        aria-label={title} tabIndex={collapsed ? -1 : undefined} aria-current={active === path ? 'page' : undefined}
        draggable={false} {...handle} onClick={onNavigate}>
        <Icon size={19} strokeWidth={1.7}/>
        {path === 'agent' ? <AgentLabel/> : <span className="icon-label">{title}</span>}
        {path === 'relay' && <MessageCount read={messageCount}/>}
      </a></Fragment>
    })}
    </div></div>
  </section></>
})
