import { Bell, Boxes, Building2, ClipboardCheck, ClipboardList, Landmark, UsersRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Permission } from '../core'

/** Add a module entry, permission, and route view when a department is enabled. */
export interface WorkspaceModule {
  path: string
  title: string
  group: string
  icon: LucideIcon
  permission?: Permission
}

export const modules: WorkspaceModule[] = [
  { path: 'catalog', title: 'Material sourcing', group: 'Procurement', icon: Boxes },
  { path: 'suppliers', title: 'Supplier directory', group: 'Procurement', icon: Building2 },
  { path: 'orders', title: 'Purchase orders', group: 'Procurement', icon: ClipboardList },
  { path: 'approvals', title: 'Purchase approvals', group: 'Finance', icon: ClipboardCheck, permission: 'review' },
  { path: 'finance', title: 'Financial overview', group: 'Finance', icon: Landmark, permission: 'finance' },
  { path: 'inbox', title: 'Notifications', group: 'Workspace', icon: Bell },
  { path: 'admin', title: 'User permissions', group: 'Workspace', icon: UsersRound, permission: 'admin' },
]
