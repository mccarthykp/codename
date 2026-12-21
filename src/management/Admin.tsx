import { Form, AddRow } from '../design/workflows'
import { Button, Input } from '../design/controls'
import { Disclosure, OverlayPresence } from '../shell/OverlayPresence'
import { memo, useCallback, useState, type FormEvent, type SetStateAction } from 'react'
import { LockKeyhole, Plus } from 'lucide-react'
import { can, connected, initialUserGrants, isWorkspaceAdmin, findRole, repository, workspaceUsers, type Permission, type Role, type RoleDefinition, type State, type User } from '../core'
import { compareNames } from '../shell/compareNames'
import { PermissionActions, PermissionFields, RoleSelect } from './Permissions'
import { UserAvatar } from '../shell/UserAvatar'
import { Dialog, DialogActions } from '../design/Dialog'
import { AccessMessage, Feedback, type ManagementProps, messageOf } from './shared'

export function AddUser({ state, actorId, done }: { state: State; actorId: string; done: () => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role | ''>(() => findRole(state, 'operations') ? 'operations' : '')
  const selected = role ? findRole(state, role) : undefined
  const workspaceAI = !!state.workspaceModel?.enabled && connected(state.workspaceModel)
  const [permissions, setPermissions] = useState<Permission[]>(() => selected ? initialUserGrants(selected, workspaceAI) : [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  function selectRole(next:RoleDefinition) {
    setRole(next.id)
    setPermissions(initialUserGrants(next, workspaceAI))
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !selected) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(actorId, {
        type: 'addUser', name, email, role: selected.id, permissions: permissions.filter(item => selected.permissions.includes(item)),
      })
      done()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  return <Form className="mg mg-add-user" aria-label="Add user" onSubmit={submit}>
    <div className="settings-card mg-user-fields">
      <label>Full name
        <Input name="name" required maxLength={100} pattern=".*\S.*" placeholder="Alex Morgan" autoComplete="off"
          value={name} disabled={busy} onChange={event => { setName(event.target.value); setError('') }} />
      </label>
      <label>Email address
        <Input type="email" required maxLength={254} placeholder="name@example.com" autoComplete="off"
          value={email} disabled={busy} onChange={event => { setEmail(event.target.value); setError('') }} />
      </label>
      <RoleSelect state={state} role={role} busy={busy} creating={isWorkspaceAdmin(state, actorId)} onChange={selectRole} />
    </div>
    {selected && <>
      <h3>Permissions</h3>
      <PermissionFields available={selected.permissions} draft={permissions}
        busy={busy || role === 'admin'} onChange={setPermissions} />
    </>}
    {role === 'admin' && <span className="mg-caption">
      <LockKeyhole size={15} /><span className="icon-label">Administrator permissions are fixed.</span>
    </span>}
    <Feedback error={error} />
    <div className="mg-add-footer">
      <small>Use a sample name and email. This demo saves users locally and sends no invitations.</small>
      <Button variant="primary" type="submit" disabled={busy || !selected}>
        <Plus aria-hidden="true" size={16} /><span className="icon-label">{busy ? 'Adding...' : 'Add user'}</span>
      </Button>
    </div>
  </Form>
}

function PermissionsEditor({ state, user, grants, actorId, saved }: {
  state: State
  user: User
  grants: Permission[]
  actorId: string
  saved: (value: string) => void
}) {
  const [role, setRole] = useState(user.role)
  const selected = findRole(state, role)
  const [draft, setDraft] = useState<Permission[]>(grants)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = user.role === 'admin' || user.id === actorId
  const selectRole = useCallback((next: RoleDefinition) => {
    setRole(next.id)
    setDraft(grants.filter(item => next.permissions.includes(item)))
    setError('')
    saved('')
  }, [grants, saved])
  const changePermissions = useCallback((next: SetStateAction<Permission[]>) => {
    setError('')
    saved('')
    setDraft(next)
  }, [saved])
  const dirty = role !== user.role || grants.length !== draft.length || grants.some(item => !draft.includes(item))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!dirty || locked || busy || !selected) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(actorId, {
        type: 'permissions', userId: user.id, role, permissions: draft.filter(item => selected.permissions.includes(item)),
      })
      saved('Permissions saved for ' + user.name + '.')
    } catch (reason) { setError(messageOf(reason)) }
    finally { setBusy(false) }
  }
  return <form className="mg-permission-form" aria-label={'Permissions for ' + user.name} onSubmit={submit}>
    {!locked && <div className="ui-form mg-user-fields">
      <RoleSelect state={state} role={role} busy={busy} onChange={selectRole} />
    </div>}
    <PermissionFields available={selected?.permissions ?? []} draft={draft} busy={locked || busy} onChange={changePermissions} />
    <div className="mg-permission-footer">{locked ? <span className="mg-caption"><LockKeyhole size={15} /><span className="icon-label">{user.role === 'admin' ? 'Administrator permissions are fixed.' : 'You cannot change your own permissions during delegation.'}</span></span>
      : <><span className="mg-caption">{dirty ? 'Unsaved changes' : 'Permissions saved'}</span><Button type="submit" variant="primary" disabled={!dirty || busy || !selected}>
        {busy ? 'Saving…' : 'Save permissions'}</Button></>}</div><Feedback error={error} />
  </form>
}

function RemoveUserDialog({ user, actorId, close }: { user: User; actorId: string; close: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    if (busy) return
    setBusy(true)
    try {
      await repository.execute(actorId, { type: 'removeUser', userId: user.id })
      close()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  return <Dialog confirmation title={`Remove "${user.name}" from workspace?`} close={close}
    description="They will lose access to Demo Workspace and disappear from the user switcher. Their past orders and activity will remain.">
    <Feedback error={error} />
    <DialogActions>
      <Button type="button" variant="outline" onClick={close}>Cancel</Button>
      <Button type="button" variant="destructive" disabled={busy} onClick={remove}>
        {busy ? 'Removing...' : 'Remove user'}
      </Button>
    </DialogActions>
  </Dialog>
}

type UserListProps = Pick<ManagementProps, 'state' | 'userId'> & (
  | { add: () => void; roleId?: never }
  | { roleId: Role; add?: never }
)

const UserRow = memo(function UserRow({user, actorId, admin, inRole, expanded, select, remove}: {
  user: User
  actorId: string
  admin: boolean
  inRole: boolean
  expanded: boolean
  select: (id: string | null) => void
  remove: (id: string) => void
}) {
  const locked = user.role === 'admin' || user.id === actorId
  const label = (locked ? 'View permissions for ' : 'Edit permissions for ') + user.name
  return <div className="mg-person">
    <UserAvatar user={user} />
    <span><strong>{user.name}</strong>{!inRole && <small>{user.title}</small>}</span>
    <PermissionActions label={label} expanded={expanded}
      toggle={() => select(expanded ? null : user.id)}
      remove={inRole ? undefined : {
        label: 'Remove ' + user.name + ' from workspace',
        disabledReason: user.id === actorId ? 'You cannot remove your own account.' :
          user.role === 'admin' && !admin ? 'Only admins can remove another admin.' : undefined,
        onClick: () => remove(user.id),
      }} />
  </div>
})

export function Admin({ state, userId, add, roleId }: UserListProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [success, setSuccess] = useState('')
  const [removeId, setRemoveId] = useState<string | null>(null)
  const select = useCallback((id: string | null) => {
    setSelectedId(id)
    setSuccess('')
  }, [])
  const admin = isWorkspaceAdmin(state, userId)
  const members = workspaceUsers(state)
    .filter(person => !roleId || person.role === roleId)
    .sort(compareNames)
  const removing = roleId ? undefined : members.find(user => user.id === removeId)
  if (!can(state, userId, 'admin')) return <AccessMessage />

  return <div className="mg">
    <div className="settings-card settings-list">
      {members.map(user => {
        const expanded = selectedId === user.id
        const grants = state.grants[user.id] || []
        return <div key={user.id}>
          <UserRow user={user} actorId={userId} admin={admin} inRole={Boolean(roleId)} expanded={expanded}
            select={select} remove={setRemoveId}/>
          <Disclosure open={expanded}>
            <PermissionsEditor key={user.role + ':' + grants.join(',')} state={state} user={user} grants={grants} actorId={userId} saved={setSuccess} />
            <Feedback success={success} />
          </Disclosure>
        </div>
      })}
      {!members.length && <p className="mg-padding" role="status">No users are assigned to this role.</p>}
      {add && <AddRow label="Add user" onClick={add}/>}
    </div>
    <OverlayPresence>
      {removing && <RemoveUserDialog user={removing} actorId={userId} close={() => setRemoveId(null)} />}
    </OverlayPresence>
  </div>
}
