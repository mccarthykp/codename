import { useState, type FormEvent } from 'react'
import { Check, LockKeyhole, ShieldCheck } from 'lucide-react'
import { can, repository, rolePermissions, users, type Permission, type User } from '../core'
import { AccessMessage, Feedback, type ManagementProps, messageOf } from './shared'

const permissionCopy: Record<Permission, [string, string]> = {
  request: ['Request materials', 'Manage preferred suppliers and submit purchase requests.'],
  fulfill: ['Manage fulfillment', 'Issue approved purchase orders and update simulated tracking.'],
  finance: ['View finance dashboard', 'View working capital, revenue, receivables, and debt.'],
  review: ['Review purchases', 'Approve or decline requests and send decisions to operations.'],
  funding: ['Request financing', 'Submit internal financing requests against sample credit facilities.'],
  admin: ['Manage user access', 'Configure individual permissions within each role.'],
}

function PermissionsEditor({ user, grants, actorId, saved }: {
  user: User
  grants: Permission[]
  actorId: string
  saved: (value: string) => void
}) {
  const [draft, setDraft] = useState<Permission[]>(grants)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = user.role === 'admin'
  const dirty = grants.length !== draft.length || grants.some(item => !draft.includes(item))
  function toggle(item: Permission) {
    setError('')
    saved('')
    if (draft.includes(item)) {
      setDraft(draft.filter(value => value !== item && !(item === 'finance' && (value === 'review' || value === 'funding'))))
    } else {
      setDraft([...draft, item])
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!dirty || locked) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(actorId, { type: 'permissions', userId: user.id, permissions: draft })
      saved('Permissions saved for ' + user.name + '.')
    } catch (reason) { setError(messageOf(reason)) }
    finally { setBusy(false) }
  }
  return <form className="mg-panel mg-permission-form" onSubmit={submit}><div className="mg-section-title mg-padding"><div>
    <h2>{user.name}</h2><p>{user.title}</p></div><ShieldCheck aria-hidden="true" /></div>
    <div className="mg-permission-list">{rolePermissions[user.role].map(item => {
      const needsFinance = (item === 'review' || item === 'funding') && !draft.includes('finance')
      return <label className="mg-permission" key={item}>
        <span><strong>{permissionCopy[item][0]}</strong><small>{permissionCopy[item][1]}</small>
        {needsFinance && <small>Enable finance dashboard access first.</small>}</span>
        <span className="mg-switch"><input type="checkbox" disabled={locked || busy || needsFinance} checked={draft.includes(item)}
          aria-label={permissionCopy[item][0]} onChange={() => toggle(item)} /><i aria-hidden="true" /></span>
      </label>
    })}</div>
    <div className="mg-permission-footer">{locked ? <span className="mg-caption"><LockKeyhole size={15} /><span className="icon-label">Administrator permissions are fixed.</span></span>
      : <><span className="mg-caption">{dirty ? 'Unsaved changes' : 'Permissions saved'}</span><button type="submit" className="mg-btn primary" disabled={!dirty || busy}>
        <Check size={16} /><span className="icon-label">{busy ? 'Saving…' : 'Save permissions'}</span></button></>}</div><Feedback error={error} />
  </form>
}

export function Admin({ state, userId }: ManagementProps) {
  const [selectedId, setSelectedId] = useState(users[0].id)
  const [success, setSuccess] = useState('')
  if (!can(state, userId, 'admin')) return <AccessMessage />
  const selected = users.find(user => user.id === selectedId)!
  const grants = state.grants[selectedId] || []
  return <div className="mg"><header className="mg-page-title"><div><h1>User permissions</h1>
    <p>Manage what each person can view and do in the workspace.</p></div></header>
    <Feedback success={success} /><div className="mg-admin-grid"><div className="mg-panel mg-user-list overflow-hidden"><div className="mg-section-title mg-padding">
      <h2>Workspace users</h2><span className="mg-count">{users.length}</span></div>
      {users.map(user => <button key={user.id} className="mg-person" aria-pressed={selectedId === user.id}
        onClick={() => { setSelectedId(user.id); setSuccess('') }}><span className="mg-avatar">{user.name.split(' ').map(part => part[0]).join('')}</span>
        <span><strong>{user.name}</strong><small>{user.title}</small></span>{selectedId === user.id && <Check size={16} />}</button>)}</div>
      <PermissionsEditor key={selectedId + ':' + grants.join(',')} user={selected} grants={grants} actorId={userId} saved={setSuccess} /></div>
  </div>
}
