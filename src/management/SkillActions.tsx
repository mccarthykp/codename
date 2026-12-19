import { Copy, Ellipsis, Pencil, Send, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { ActionsMenu } from '../shell/ActionsMenu'
import { repository, type AgentSkill, type SkillCandidate } from '../core'
import { OverlayPresence } from '../shell/OverlayPresence'
import { Dialog, Feedback, messageOf } from './shared'

type EditableSkill = AgentSkill | SkillCandidate
export type SkillDecision = 'suggest' | 'promote' | 'decline' | 'delete'
type Action = 'edit' | SkillDecision

export function SkillConfirmation({action, name, busy, error, cancel, confirm}: {
  action: SkillDecision; name: string; busy: boolean; error: string; cancel: () => void; confirm: () => void
}) {
  const destructive = action === 'delete' || action === 'decline'
  const label = {suggest:'Send for review', promote:'Promote to workspace', decline:'Decline promotion', delete:'Delete skill'}[action]
  const message = {
    suggest: `Send a copy of “${name}” and its instructions to workspace admins for review. Your original stays personal.`,
    promote: `Make “${name}” available to everyone with Agent access? The original personal skill will stay unchanged.`,
    decline: `The person who submitted “${name}” will be notified. Their personal skill will stay unchanged.`,
    delete: `“${name}” and its instructions will be deleted.`,
  }[action]
  return <Dialog title={action === 'suggest' ? 'Promote to workspace?' : label + '?'} confirmation close={cancel}>
    <p className="mg-description">{message}</p>
    <Feedback error={error}/>
    <div className="mg-actions">
      <button type="button" className="mg-btn" disabled={busy} onClick={cancel}>Cancel</button>
      <button type="button" className={'mg-btn ' + (destructive ? 'danger' : 'primary')} disabled={busy} onClick={confirm}>{label}</button>
    </div>
  </Dialog>
}

export function SkillActions({item, edit, submitted, actorId, admin}: {
  item: EditableSkill; edit: () => void; submitted: boolean; actorId: string; admin: boolean
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState(false)
  const [pending, setPending] = useState<SkillDecision>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const candidate = 'submittedBy' in item

  function choose(value: Action) {
    anchor.current?.focus({preventScroll:true})
    setMenu(false)
    if (value === 'edit') edit()
    else {
      setError('')
      setPending(value === 'suggest' && admin ? 'promote' : value)
    }
  }
  async function confirm() {
    if (busy) return
    setBusy(true)
    try {
      await repository.execute(actorId, pending === 'suggest' || pending === 'promote' ? {type:'suggestSkill', id:item.id} :
        candidate ? {type:'declineSkill', id:item.id, revision:item.revision} : {type:'deleteSkill', id:item.id})
      setPending(undefined)
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }
  function cancel() {
    if (!busy) setPending(undefined)
  }

  return <>
    <button type="button" ref={anchor} aria-label="Skill actions" aria-description={item.name}
      className="skill-actions icon-button" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
      <Ellipsis aria-hidden="true" />
    </button>
    <OverlayPresence>
      {menu && <ActionsMenu label="Skill actions" anchor={anchor.current!} close={setMenu}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose('edit')}><Pencil/>Edit</button>
        <button type="button" role="menuitem" tabIndex={-1} disabled={submitted} onClick={() => choose(candidate ? 'edit' : 'suggest')}>
          <Send/>Promote to workspace
        </button>
        <button type="button" role="menuitem" tabIndex={-1} disabled><Copy/>Copy to team</button>
        <button type="button" role="menuitem" tabIndex={-1} className="text-danger" onClick={() => choose(candidate ? 'decline' : 'delete')}>
          {candidate ? <><X/>Decline</> : <><Trash2/>Delete</>}
        </button>
      </ActionsMenu>}
    </OverlayPresence>
    <OverlayPresence>
      {pending && <SkillConfirmation action={pending} name={item.name} busy={busy} error={error}
        cancel={cancel} confirm={confirm}/>}
    </OverlayPresence>
  </>
}
