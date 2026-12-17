import { Disclosure, OverlayPresence } from '../shell/OverlayPresence'
import { memo, useCallback, useRef, useState, type FormEvent } from 'react'
import { ChevronRight, Plus, ShieldCheck } from 'lucide-react'
import { repository, rolePermissions, workspaceRoles, workspaceUsers, type Permission, type Role, type RoleDefinition, type State } from '../core'
import { compareNames } from '../shell/compareNames'
import { PermissionActions, PermissionFields } from './Permissions'
import { Dialog, Feedback, messageOf } from './shared'

function RemoveRoleDialog({ actorId, role, assignedCount, showUsers, close }: {
  actorId: string
  role: RoleDefinition
  assignedCount: number
  showUsers: (role: Role) => void
  close: (removed: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const assigned = assignedCount > 0

  async function remove() {
    if (busy || assigned) return
    setBusy(true)
    try {
      await repository.execute(actorId, { type: 'removeRole', roleId: role.id })
      close(true)
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  return <Dialog confirmation title={`Remove "${role.name}" role?`} close={() => close(false)}>
    <p className="mg-description" aria-live="polite">
      {assignedCount} {assignedCount === 1 ? 'current user is' : 'current users are'} assigned to this role.
      {assigned && (assignedCount === 1
        ? ' Reassign this user before removing the role.'
        : ' Reassign these users before removing the role.')}
    </p>
    <div className="mg-form">
      <Feedback error={error} />
      <div className="mg-actions">
        <button type="button" className="mg-btn" onClick={() => close(false)}>Cancel</button>
        {assigned
          ? <button key="view" type="button" className="mg-btn primary" onClick={() => showUsers(role.id)}>View users</button>
          : <button key="remove" type="button" className="mg-btn danger" disabled={busy} onClick={remove}>
              {busy ? 'Removing…' : 'Remove role'}
            </button>}
      </div>
    </div>
  </Dialog>
}

const RoleRow = memo(function RoleRow({role, assignedCount, actorId, editable, editing, edit, remove, showUsers, finishEdit}: {
  role: RoleDefinition
  assignedCount: number
  actorId: string
  editable: boolean
  editing: boolean
  edit: (id: Role | null) => void
  remove: (id: Role) => void
  showUsers: (id: Role) => void
  finishEdit: () => void
}) {
  const countLabel = assignedCount === 1 ? 'user assigned' : 'users assigned'
  return <div>
    <div className="mg-person">
      <ShieldCheck size={18} aria-hidden="true" className="text-muted" />
      <span><strong>{role.name}</strong>
        <small>
          <button type="button" className="mg-role-count counted-control" data-role-id={role.id}
            aria-label={assignedCount + ' ' + countLabel + ' to ' + role.name}
            onClick={() => showUsers(role.id)}>
            <b><span>{assignedCount}</span></b> <span className="icon-label">{countLabel}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </small>
      </span>
      {editable && <PermissionActions label={'Edit permissions for ' + role.name}
        expanded={editing}
        toggle={() => edit(editing ? null : role.id)}
        remove={{ label: 'Remove role ' + role.name, onClick: () => remove(role.id) }} />}
    </div>
    <Disclosure open={editing && editable}>
      <RoleForm key={JSON.stringify([role.id, role.name, role.permissions])} actorId={actorId} role={role} done={finishEdit} />
    </Disclosure>
  </div>
})

export function Roles({ state, actorId, add, showUsers }: {
  state: State
  actorId: string
  add: () => void
  showUsers: (role: Role) => void
}) {
  const [editing, setEditing] = useState<Role | null>(null)
  const [removeId, setRemoveId] = useState<Role | null>(null)
  const ownRole = state.users.find(user => user.id === actorId)?.role
  const counts = new Map<Role, number>()
  for (const { role } of workspaceUsers(state)) counts.set(role, (counts.get(role) ?? 0) + 1)
  const roles = workspaceRoles(state).sort(compareNames)
  const removing = roles.find(role => role.id === removeId)
  const focusAdd = useRef(false)
  const [viewAfterExit, setViewAfterExit] = useState<Role | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const finishEdit = useCallback(() => {
    list.current?.querySelector<HTMLButtonElement>('button[aria-expanded=true]')?.focus()
    setEditing(null)
  }, [])

  return <div className="mg">
    <div className="settings-card settings-list" ref={list}>
      {roles.map(role =>
        <RoleRow key={role.id} role={role} assignedCount={counts.get(role.id) ?? 0}
          actorId={actorId} editable={role.id !== 'admin' && role.id !== ownRole}
          editing={editing === role.id} edit={setEditing} remove={setRemoveId}
          showUsers={showUsers} finishEdit={finishEdit}/>
      )}
      <button ref={addButton} type="button" className="mg-add-trigger" onClick={add}>
        <Plus size={16} aria-hidden="true" /><span className="icon-label">Add role</span>
      </button>
    </div>
    <OverlayPresence onExited={() => {
      if (focusAdd.current) addButton.current?.focus()
      focusAdd.current = false
      if (viewAfterExit) showUsers(viewAfterExit)
    }}>
      {removing && <RemoveRoleDialog actorId={actorId} role={removing} assignedCount={counts.get(removing.id) ?? 0}
        showUsers={role => { setViewAfterExit(role); setRemoveId(null) }} close={removed => {
          setRemoveId(null)
          if (removed) {
            if (editing === removing.id) setEditing(null)
            focusAdd.current = true
          }
        }} />}
    </OverlayPresence>
  </div>
}

export function RoleForm({ actorId, role, done }: { actorId: string; role?: RoleDefinition; done: () => void }) {
  const [name, setName] = useState(role?.name ?? '')
  const [permissions, setPermissions] = useState<Permission[]>(role?.permissions ?? [])
  const dirty = !role || name.trim().replace(/\s+/g, ' ') !== role.name ||
    permissions.length !== role.permissions.length || role.permissions.some(item => !permissions.includes(item))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !dirty) return
    setBusy(true)
    try {
      await repository.execute(actorId, role
        ? { type: 'editRole', roleId: role.id, name, permissions }
        : { type: 'addRole', name, permissions })
      done()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  return <form className={'mg mg-form mg-add-user' + (role ? ' mg-role-editor' : '')}
    aria-label={role ? 'Edit role ' + role.name : 'Add role'} onSubmit={submit}>
    <div className="settings-card mg-user-fields">
      <label>Role name
        <input name="name" required maxLength={60} pattern=".*\S.*" placeholder="Purchasing coordinator" autoComplete="off"
          value={name} disabled={busy} onChange={event => { setName(event.target.value); setError('') }} />
      </label>
    </div>
    <h3>Available permissions</h3>
    <small>Choose which permissions you can turn on for individual users with this role.</small>
    <PermissionFields available={rolePermissions.admin} draft={permissions} busy={busy} onChange={setPermissions} />
    <Feedback error={error} />
    {role ? <div className="mg-add-footer">
      <small>Removing a permission revokes it for current users. New permissions start off.</small>
      <button className="mg-btn primary" type="submit" disabled={busy || !dirty}>
        <span className="icon-label">{busy ? 'Saving…' : 'Save role'}</span><span className="checkmark" aria-hidden="true" />
      </button>
    </div> : <div className="mg-add-footer">
      <small>Assign the role and enable permissions under Users.</small>
      <button className="mg-btn primary" type="submit" disabled={busy}>
        <Plus aria-hidden="true" size={16} /><span className="icon-label">{busy ? 'Adding…' : 'Add role'}</span>
      </button>
    </div>}
  </form>
}
