import { Bell, Boxes, Building2, ClipboardPenLine, ClipboardList, Landmark } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Permission } from '../core'

/** Add a module entry, permission, and route view when a department is enabled. */
export interface WorkspaceModule {
  path: string
  title: string
  group: string
  icon: LucideIcon
  permission?: Permission
  // A delegated action can change what the user can do on an already readable view.
  actionPermission?: Permission
}

export const modules: WorkspaceModule[] = [
  { path: 'catalog', title: 'Material sourcing', group: 'Procurement', icon: Boxes, actionPermission: 'request' },
  { path: 'suppliers', title: 'Supplier directory', group: 'Procurement', icon: Building2, actionPermission: 'request' },
  { path: 'orders', title: 'Purchase orders', group: 'Procurement', icon: ClipboardList, actionPermission: 'fulfill' },
  { path: 'approvals', title: 'Purchase approvals', group: 'Finance', icon: ClipboardPenLine, permission: 'review' },
  { path: 'finance', title: 'Financial overview', group: 'Finance', icon: Landmark, permission: 'finance', actionPermission: 'funding' },
  { path: 'inbox', title: 'Notifications', group: 'Workspace', icon: Bell },
]
