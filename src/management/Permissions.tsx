import { useId } from 'react'
import { Trash2, UserRoundCog } from 'lucide-react'
import { workspaceRoles, type Permission, type Role, type RoleDefinition, type State } from '../core'
import { compareNames } from '../shell/compareNames'
import { SelectControl } from '../shell/SelectControl'
import { SettingToggleRow } from '../shell/SettingToggleRow'

export function PermissionActions({ label, expanded, toggle, remove }: {
  label: string
  expanded: boolean
  toggle: () => void
  remove?: {
    label: string
    onClick: () => void
    disabledReason?: string
  }
}) {
  return <div className="mg-person-actions">
    <button type="button" className="icon-button" aria-label={label} data-tooltip="left" aria-expanded={expanded} onClick={toggle}>
      <UserRoundCog aria-hidden="true" />
    </button>
    {remove && <button type="button" className="icon-button mg-remove" disabled={Boolean(remove.disabledReason)}
      aria-label={remove.label} aria-haspopup="dialog" data-tooltip="left" data-tooltip-label={remove.disabledReason} onClick={remove.onClick}>
      <Trash2 aria-hidden="true" />
    </button>}
  </div>
}

export function RoleSelect({ state, role, busy, creating = false, onChange }: {
  state: State
  role: Role | ''
  busy: boolean
  creating?: boolean
  onChange: (role: RoleDefinition) => void
}) {
  const roles = workspaceRoles(state)
    .filter(item => creating || item.id !== 'admin')
    .sort(compareNames)
  const labelId = useId()
  return <div className="mg-role-field">
    <span id={labelId}>Role</span>
    <SelectControl aria-labelledby={labelId} value={role} disabled={busy}
      onChange={event => onChange(roles.find(item => item.id === event.target.value)!)}>
      {!roles.some(item => item.id === role) && <option disabled value={role}>
        {role ? 'Role removed. Choose another role.' : 'Select a role'}
      </option>}
      {roles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </SelectControl>
  </div>
}

export const permissionCopy: Record<Permission, [title: string, description: string]> = {
  request: ['Request materials', 'Manage preferred suppliers and submit purchase requests.'],
  fulfill: ['Manage fulfillment', 'Issue approved purchase orders and update simulated tracking.'],
  finance: ['View finance dashboard', 'View working capital, revenue, receivables, and debt.'],
  review: ['Review purchases', 'Approve or decline requests and send decisions to operations.'],
  funding: ['Request financing', 'Submit internal financing requests against sample credit facilities.'],
  codenameModel: ['codename model', 'Get help using codename and ask questions about data you can access.'],
  workspaceModel: ['Workspace model', 'Build custom modules, tabs and workflows using the codename skill.'],
  admin: ['Manage user access', 'Manage users, roles and permissions in this workspace.'],
}

const accessGroups = ['Read access', 'Write access'] as const
const permissionGroup: Record<Permission, typeof accessGroups[number]> = {
  finance: 'Read access',
  codenameModel: 'Read access',
  workspaceModel: 'Write access',
  request: 'Write access',
  fulfill: 'Write access',
  review: 'Write access',
  funding: 'Write access',
  admin: 'Write access',
}

export function PermissionFields({ available, draft, busy, onChange, existing }: {
  // Only delegation can offer management access. Saved permissions stay locked.
  existing?: Permission[]
  available: Permission[]
  draft: Permission[]
  busy: boolean
  onChange: (next: Permission[]) => void
}) {
  function toggle(item: Permission) {
    if (draft.includes(item)) {
      onChange(draft.filter(value => value !== item && !(item === 'finance' && (value === 'review' || value === 'funding'))))
    } else {
      onChange([...draft, item])
    }
  }
  function renderSwitch(item: Permission) {
    const needsFinance = (item === 'review' || item === 'funding') && !draft.includes('finance')
    const locked = existing?.includes(item)
    const reserved = item === 'admin' && !existing
    const [title, description] = permissionCopy[item]
    return <SettingToggleRow key={item} title={title} description={description}
      hint={locked ? 'Already granted to this user.' : reserved ? 'Only available to Workspace admins.' :
        needsFinance ? 'Enable finance dashboard access first.' : undefined}
      checked={draft.includes(item)} disabled={locked || reserved || busy || needsFinance} onChange={() => toggle(item)} />
  }

  return <div className="mg-permission-list grid gap-grid-gap">
    {!available.length && <small className="settings-card mg-padding">This role has no optional permissions.</small>}
    {accessGroups.map(group => {
      const items = available.filter(item => permissionGroup[item] === group)
      if (!items.length) return null
      return <fieldset key={group} className="m-0 min-w-0 border-0 p-0">
        <legend className="mb-item-gap p-0 text-caption font-semibold text-muted">{group}</legend>
        <div className="settings-card">{items.map(renderSwitch)}</div>
      </fieldset>
    })}
  </div>
}
