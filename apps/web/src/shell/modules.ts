import { features, type Feature } from '../core/features'
import {
  Bell, Boxes, BriefcaseBusiness, Building2, ClipboardPenLine, ClipboardList, Clock3,
  Landmark, MessageCircle, Network, UserRoundPlus, UsersRound,
} from 'lucide-react'
import { agentModule } from '../modules/agent/workspace'
import type { LucideIcon } from 'lucide-react'
import { peopleViews, can, type PeopleView, type Permission, type State } from '../core'

/** Add a module entry, permission, and route view when a department is enabled. */
export interface WorkspaceModule {
  path: string
  feature?: Feature
  title: string
  // null places a tab above the modules. Omit group to keep a route out of the sidebar.
  group?: string | null
  icon: LucideIcon
  // Tabs without an explicit position default to alphabetical order.
  defaultOrder?: number
  // The Agent tab is available with either model permission.
  anyOf?: readonly Permission[]
  // A delegated action can change what the user can do on an already readable view.
  actionPermission?: Permission
}

const peopleIcons: Record<PeopleView['path'], LucideIcon> = {
  'org-chart': Network,
  onboarding: UserRoundPlus,
  hiring: BriefcaseBusiness,
  'time-tracking': Clock3,
  employees: UsersRound,
}

export const registry: WorkspaceModule[] = [
  { path: 'catalog', title: 'Material sourcing', feature: 'procurement', group: 'Procurement', icon: Boxes, actionPermission: 'request' },
  { path: 'suppliers', title: 'Supplier directory', feature: 'procurement', group: 'Procurement', icon: Building2, actionPermission: 'request' },
  { path: 'orders', title: 'Purchase orders', feature: 'procurement', group: 'Procurement', icon: ClipboardList, actionPermission: 'fulfill' },
  { path: 'approvals', title: 'Purchase approvals', feature: 'finance', group: 'Finance', icon: ClipboardPenLine, anyOf: ['review'] },
  { path: 'finance', title: 'Overview', feature: 'finance', group: 'Finance', icon: Landmark, anyOf: ['finance'], actionPermission: 'funding' },
  ...peopleViews.map<WorkspaceModule>(({path, title, permission}, defaultOrder) => ({
    path, title, feature: path === 'org-chart' ? 'orgChart' : 'people', group: 'People', icon: peopleIcons[path], defaultOrder, anyOf: [permission],
    actionPermission: path === 'org-chart' ? 'people.org-chart.edit' as const : undefined,
  })),
  ...(agentModule ? [agentModule] : []),
  { path: 'relay', feature: 'relay', title: 'Relay', group: null, icon: MessageCircle },
  { path: 'inbox', title: 'Notifications', icon: Bell },
]

export const modules = registry.filter(item => !item.feature || features[item.feature])

// Keep pre-Relay links, home preferences and pinned tab order usable.
export function workspacePath(path: string) {
  return path.replace(/^messages(?=\/|$)/, 'relay')
}

export function canOpenModule(state: State, userId: string, item: WorkspaceModule) {
  return !item.anyOf || item.anyOf.some(permission => can(state, userId, permission))
}

export const homeKey = (id: string) => 'codename.home.' + id

export function preferredHome(id: string) {
  try { return workspacePath(localStorage.getItem(homeKey(id)) || '') } catch { return '' }
}
