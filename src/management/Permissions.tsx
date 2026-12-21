import { IconButton } from '../design/controls'
import { memo, useId, type Dispatch, type SetStateAction } from 'react'
import { Trash2, UserRoundCog } from 'lucide-react'
import { workspaceRoles, type Permission, type Role, type RoleDefinition, type State } from '../core'
import { compareNames } from '../shell/compareNames'
import { SelectControl } from '../shell/SelectControl'
import { SettingToggleRow, type ToggleHint } from '../shell/SettingToggleRow'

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
    <IconButton icon={UserRoundCog} label={label} data-tooltip="left" aria-expanded={expanded} onClick={toggle}/>
    {remove && <IconButton icon={Trash2} className="mg-remove" disabled={Boolean(remove.disabledReason)}
      label={remove.label} aria-haspopup="dialog" data-tooltip="left" data-tooltip-label={remove.disabledReason}
      onClick={event => { event.currentTarget.focus({preventScroll:true}); remove.onClick() }}/>}
  </div>
}

export const RoleSelect = memo(function RoleSelect({ state, role, busy, creating = false, onChange }: {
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
})

export const permissionCopy: Record<Permission, [title: string, description: string]> = {
  request: ['Request materials', 'Manage preferred suppliers and submit purchase requests.'],
  fulfill: ['Manage fulfillment', 'Issue approved purchase orders and update simulated tracking.'],
  finance: ['View finance dashboard', 'View working capital, revenue, receivables, and debt.'],
  review: ['Review purchases', 'Approve or decline requests and send decisions to operations.'],
  funding: ['Request financing', 'Submit internal financing requests against sample credit facilities.'],
  codenameModel: ['codename model', 'Use the model provided by codename in Agent.'],
  workspaceModel: ['Workspace model', 'Use the models enabled by your workspace in Agent.'],
  'agent.modules.draft': ['Draft modules', 'Design read-only module previews with an allowed model. Data access and publishing are separate.'],
  externalEmail: ['Send external email', 'Email people outside the workspace from your verified work account.'],
  admin: ['Manage user access', 'Manage users, roles and permissions in this workspace.'],
}

const accessGroups = ['Read access', 'Write access', 'Model access', 'Agent capabilities'] as const
const permissionGroup: Record<Permission, typeof accessGroups[number]> = {
  finance: 'Read access',
  codenameModel: 'Model access',
  workspaceModel: 'Model access',
  'agent.modules.draft': 'Agent capabilities',
  request: 'Write access',
  fulfill: 'Write access',
  review: 'Write access',
  funding: 'Write access',
  externalEmail: 'Write access',
  admin: 'Write access',
}

type UpdatePermissions = Dispatch<SetStateAction<Permission[]>>

const PermissionSwitch = memo(function PermissionSwitch({item, checked, disabled, hint, onChange}: {
  item: Permission
  checked: boolean
  disabled: boolean
  hint?: ToggleHint
  onChange: UpdatePermissions
}) {
  const [title, description] = permissionCopy[item]
  function toggle() {
    onChange(draft => draft.includes(item)
      ? draft.filter(value => value !== item && !(item === 'finance' && (value === 'review' || value === 'funding')))
      : [...draft, item])
  }
  return <SettingToggleRow title={title} description={description}
    checked={checked} disabled={disabled} hint={hint} onChange={toggle} />
})

export const PermissionFields = memo(function PermissionFields({ available, draft, busy, onChange, existing, forRole }: {
  forRole?: boolean
  // Only delegation can offer management access. Saved permissions stay locked.
  existing?: Permission[]
  available: Permission[]
  draft: Permission[]
  busy: boolean
  onChange: UpdatePermissions
}) {
  const hasFinance = draft.includes('finance') || existing?.includes('finance')
  function renderSwitch(item: Permission) {
    const requiresFinance = item === 'review' || item === 'funding'
    const needsFinance = requiresFinance && !hasFinance
    const locked = existing?.includes(item)
    const reserved = item === 'admin' && !existing
    let hint: ToggleHint | undefined
    if (locked) hint = 'Already granted to this user.'
    else if (forRole && requiresFinance) hint = {prerequisite:'Requires finance dashboard', met:!!hasFinance}
    else if (forRole && reserved) hint = {prerequisite:'Workspace admins only', met:false}
    else if (reserved) hint = 'Only available to Workspace admins.'
    else if (needsFinance) hint = 'Enable finance dashboard access first.'
    return <PermissionSwitch key={item} item={item} hint={hint}
      checked={locked || draft.includes(item)} disabled={locked || reserved || busy || needsFinance} onChange={onChange} />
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
})
