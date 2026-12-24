import { Form } from '../design/workflows'
import { Button, Input } from '../design/controls'
import { useEffect, useRef, useState } from 'react'
import { OverlayPresence } from '../shell/OverlayPresence'
import { Clock3, ShieldCheck } from 'lucide-react'
import { permissionCopy, PermissionFields, visiblePermission } from './Permissions'
import { activeDelegation, repository, rolePermissions, workspaceUsers, type Permission, type State } from '../core'
import { compareNames } from '../shell/compareNames'
import { SelectControl } from '../shell/SelectControl'
import { UserAvatar } from '../shell/UserAvatar'
import { Dialog, DialogActions } from '../design/Dialog'
import { Feedback, messageOf } from './shared'

const units = { Minutes: 1, Hours: 60, Days: 1440 }
const formatter = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'long'})

function PermissionSummary({permissions: saved, mobile}: {permissions: Permission[]; mobile: boolean}) {
  const permissions = saved.filter(visiblePermission)
  if (!permissions.length) return null
  if (mobile) return <>
    <div className="setting-toggle-row"><strong>Temporary permissions</strong></div>
    {permissions.map(item => {
      const [title, description] = permissionCopy[item]
      return <div key={item} className="setting-toggle-row"><div>
        <strong>{title}</strong><small>{description}</small>
      </div></div>
    })}
  </>
  return <div className="setting-toggle-row"><div>
    <strong>Temporary permissions</strong>
    {permissions.map(item => <small key={item}>{permissionCopy[item][0]}</small>)}
  </div></div>
}

export function DelegationNotice({state, userId, profile, mobile}: {state: State; userId: string; profile: boolean; mobile: boolean}) {
  const grant = activeDelegation(state)
  if (grant?.userId !== userId || !grant.permissions.some(visiblePermission)) return null
  const admin = state.users.find(user => user.id === grant.grantedBy)!
  return <>
    <div className="settings-card delegated-notice" role="status">
      <ShieldCheck size={18} aria-hidden="true" />
      <div><strong>Delegated access</strong>
        <div>Granted by {admin.name} until {formatter.format(grant.expiresAt)}.</div>
      </div>
    </div>
    {profile && <div className="settings-card mb-panel-inset"><PermissionSummary permissions={grant.permissions} mobile={mobile} /></div>}
  </>
}

export function Delegate({state, actorId, mobile}: {state: State; actorId: string; mobile: boolean}) {
  const grant = activeDelegation(state)
  const users = workspaceUsers(state).filter(user => user.role !== 'admin').sort(compareNames)
  const [selected, setSelected] = useState('')
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [amount, setAmount] = useState('8')
  const [unit, setUnit] = useState<keyof typeof units>('Hours')
  const [pending, setPending] = useState<string | null>(null)
  const actionId = grant ? grant.id + ':' + grant.revision : 'new'
  const [editId, setEditId] = useState<string | null>(null)
  const editing = !!grant && editId === actionId
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const person = users.find(user => user.id === (grant?.userId ?? selected))
  const saved = person ? state.grants[person.id]! : []
  const minutes = Number(amount) * units[unit]
  const duration = amount + ' ' + (Number(amount) === 1 ? unit.slice(0, -1) : unit).toLowerCase()
  const action = editing ? 'Save changes' : grant ? 'End delegation' : 'Delegate access'
  const proposedEnd = (grant?.startsAt ?? Date.now()) + minutes * 60_000
  const validDuration = Number.isSafeInteger(Number(amount)) && minutes > 0 && Number.isFinite(new Date(proposedEnd).getTime())
  const future = validDuration && proposedEnd > Date.now()
  const changed = !grant || proposedEnd !== grant.expiresAt || grant.permissions.length !== permissions.length ||
    permissions.some(item => !grant.permissions.includes(item))
  const canSave = person && permissions.length > 0 && future && changed && !busy
  const editButton = useRef<HTMLButtonElement>(null)
  const durationField = useRef<HTMLInputElement>(null)

  const restoreEndFocus = useRef(false)
  const endButton = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLDivElement>(null)

  // Discard a stale confirmation if another tab changes the delegation.
  useEffect(() => {
    setPending(null)
    setError('')
    setSelected('')
    setEditId(null)
  }, [actionId])

  // A different recipient or a change to saved access requires a fresh selection.
  const savedKey = saved.join(',')
  useEffect(() => {
    setEditId(null)
    setPermissions([])
    setPending(null)
    setError('')
  }, [person?.id, savedKey])

  function edit() {
    if (!grant) return
    const total = (grant.expiresAt - grant.startsAt) / 60_000
    const size = total % units.Days === 0 ? 'Days' : total % units.Hours === 0 ? 'Hours' : 'Minutes'
    setAmount(String(total / units[size]))
    setUnit(size)
    setPermissions(grant.permissions.filter(item => !saved.includes(item)))
    setEditId(actionId)
    requestAnimationFrame(() => durationField.current?.focus())
  }

  function discard() {
    setEditId(null)
    setPermissions([])
    requestAnimationFrame(() => editButton.current?.focus())
  }

  function cancel() {
    if (busy) return
    restoreEndFocus.current = !!grant && !editing
    setError('')
    setPending(null)
  }

  async function submit() {
    if (!person || busy) return
    setBusy(true)
    try {
      if (!grant) {
        await repository.execute(actorId, {type: 'delegate', userId: person.id, minutes, permissions})
      } else if (editing) {
        await repository.execute(actorId, {type: 'editDelegation', id: grant.id, revision: grant.revision, minutes, permissions})
      } else {
        await repository.execute(actorId, {type: 'endDelegation', id: grant.id})
      }
      setPending(null)
      setSelected('')
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  return <div className="mg">
    {grant && person && !editing ? <div className="ui-form">
      <div className="settings-card">
        <div className="settings-identity"><UserAvatar user={person} /><div>
          <strong>{person.name}</strong><small>{person.title}</small>
        </div></div>
        <div className="setting-toggle-row"><div><strong>Delegation active</strong>
          <small>Ends {formatter.format(grant.expiresAt)}</small></div></div>
        <PermissionSummary permissions={grant.permissions} mobile={mobile} />
      </div>
      <div className="mg-actions flex-wrap">
        <Button ref={editButton} type="button" variant="outline" onClick={edit}>Edit delegation</Button>
        <Button ref={endButton} type="button" variant="destructive" onClick={() => setPending(actionId)}>{action}</Button>
      </div>
    </div> : !users.length ? <p>Add a non-admin user to delegate access.</p> :
      <Form className="mg-add-user" aria-label={editing ? 'Edit delegation' : 'New delegation'} onSubmit={event => {
        event.preventDefault()
        if (canSave) setPending(actionId)
      }}>
        <div className="settings-card mg-user-fields">
          {editing && person ? <div className="flex items-center gap-item-gap">
            <UserAvatar user={person} />
            <div className="min-w-0 wrap-anywhere"><strong>{person.name}</strong><small>{person.title}</small></div>
          </div> : <div ref={picker} className="mg-role-field mg-recipient"><span>Workspace user</span>
            <SelectControl required aria-label="Workspace user" value={person?.id ?? ''} onChange={event => setSelected(event.target.value)}>
              <option value="" disabled>Select a user</option>
              {users.map(user => <option key={user.id} value={user.id}>{user.name} · {user.title}</option>)}
            </SelectControl>
          </div>}
          <label>{editing ? 'Total duration' : 'Duration'}<Input ref={durationField} type="number" min="1" step="1" required value={amount} onChange={event => setAmount(event.target.value)} /></label>
          <div className="mg-role-field"><span>Unit</span>
            <SelectControl aria-label="Unit" value={unit} onChange={event => setUnit(event.target.value as keyof typeof units)}>
              {Object.keys(units).map(name => <option key={name}>{name}</option>)}
            </SelectControl>
          </div>
        </div>
        {editing && <div>
          <small>Duration is measured from the original start on {formatter.format(grant.startsAt)}.</small>
          {future ? <small aria-live="polite">Ends {formatter.format(proposedEnd)}</small> :
            <small role="alert">Choose a whole number of minutes, hours or days that ends in the future.</small>}
        </div>}
        <header>
          <h3>Temporary permissions</h3>
          <small>{person ? 'Choose which permissions to grant temporarily. Saved access stays in place.' : 'Select a user to choose their temporary access.'}</small>
        </header>
        <PermissionFields agentEnabled={state.workspaceModel?.enabled} available={rolePermissions.admin} existing={saved} draft={permissions}
          busy={!person || busy} onChange={setPermissions} />
        {editing && !permissions.length && <small>Keep at least one temporary permission or cancel and select End delegation.</small>}
        <div className="mg-add-footer">
          {editing ? <Button type="button" variant="outline" onClick={discard}>Cancel</Button> :
            <small>Access starts when you confirm. You can end it early here.</small>}
          <Button variant="primary" type="submit" disabled={!canSave}>
            {editing ? action : <><Clock3 size={16} aria-hidden="true" /><span className="icon-label">{action}</span></>}
          </Button>
        </div>
      </Form>}
    <OverlayPresence onExited={() => {
      if (editing) return
      if (grant) (restoreEndFocus.current ? endButton : editButton).current?.focus()
      else if (!person) picker.current?.querySelector('select')?.focus()
      restoreEndFocus.current = false
    }}>
      {pending === actionId && person && <Dialog confirmation title={editing ? 'Save delegation changes?' : action + '?'} close={cancel}
        description={editing
          ? person.name + ' will have these temporary permissions until ' + formatter.format(proposedEnd) + '.'
          : grant ? person.name + ' will lose these temporary permissions immediately.'
          : person.name + ' will receive these permissions for ' + duration + '.'}>
        <ul className="m-0 list-disc pl-section-gap text-interface">
          {(grant && !editing ? grant.permissions : permissions).filter(visiblePermission).map(item => <li key={item}>{permissionCopy[item][0]}</li>)}
        </ul>
        {(!grant || editing) && permissions.includes('admin') && <p className="text-muted">
          They cannot delegate access, change their own permissions or manage administrators.
        </p>}
        <Feedback error={error} />
        <DialogActions>
          <Button type="button" variant="outline" disabled={busy} onClick={cancel}>Cancel</Button>
          <Button type="button" variant={grant && !editing ? 'destructive' : 'primary'} disabled={busy} onClick={submit}>{action}</Button>
        </DialogActions>
      </Dialog>}
    </OverlayPresence>
  </div>
}
