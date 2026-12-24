import { Button, IconButton } from '../../design/controls'
import { Copy, Ellipsis, Pencil, Send, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { SubmissionStatus } from './skillLabels'
import { ActionsMenu } from '../../shell/ActionsMenu'
import { repository, type AgentSkill, type ChatSkill, type Command, type SkillCandidate, type WorkspaceSkill } from '../../core'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { Dialog, DialogActions } from '../../design/Dialog'
import { Feedback, messageOf } from '../../management/shared'

export type PendingSkillAction =
  | {item: AgentSkill; action: 'suggest' | 'promote' | 'delete'}
  | {item: SkillCandidate; action: 'decline'}
  | {item: WorkspaceSkill; action: 'deleteWorkspace'}
export type SkillDecision = PendingSkillAction['action']

export function SkillConfirmation({action, name, busy, error, cancel, confirm, stale}: {
  action: SkillDecision; name: string; busy: boolean; error: string; cancel: () => void; confirm: () => void; stale?: string
}) {
  const destructive = action === 'delete' || action === 'deleteWorkspace' || action === 'decline'
  const label = {
    suggest:'Send for review', promote:'Publish', decline:'Decline promotion', delete:'Delete skill',
    deleteWorkspace:'Delete workspace skill',
  }[action]
  const message = {
    suggest: `Send a copy of “${name}” and its instructions to workspace admins for review. Your original stays personal. You can only submit it once.`,
    promote: `Make “${name}” available to everyone with Agent access? The original personal skill will stay unchanged.`,
    decline: `Decline “${name}”? This decision is final. The person who submitted it will be notified and can read the saved review copy in History.`,
    delete: `“${name}” and its instructions will be deleted.`,
    deleteWorkspace: `Everyone will lose access to the workspace copy of “${name}”. The original personal skill will stay unchanged.`,
  }[action]
  return <Dialog title={action === 'suggest' || action === 'promote' ? 'Promote to workspace?' : label + '?'} confirmation close={cancel}
    description={message}>
    {!busy && <Feedback error={stale || error}/>}
    <DialogActions>
      <Button type="button" variant="outline" disabled={busy} onClick={cancel}>Cancel</Button>
      <Button type="button" variant={destructive ? 'destructive' : 'primary'} disabled={busy || !!stale} onClick={confirm}>{label}</Button>
    </DialogActions>
  </Dialog>
}

// Keep the exact item the admin chose, including its revision, even if the
// underlying row changes or disappears while the dialog is open.
export function ConfirmSkillAction({pending, actorId, close, stale}: {
  pending: PendingSkillAction; actorId: string; close: () => void; stale: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const {item, action} = pending

  function command(): Command {
    const {id} = item
    if (action === 'deleteWorkspace') return {type:'deleteWorkspaceSkill', id, revision:item.revision ?? 0}
    if (action === 'decline') return {type:'declineSkill', id, revision:item.revision}
    return action === 'delete' ? {type:'deleteSkill', id} : {type:'suggestSkill', id}
  }

  async function confirm() {
    if (busy || stale) return
    setBusy(true)
    try {
      await repository.execute(actorId, command())
      close()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }
  return <SkillConfirmation action={action} name={item.name} busy={busy} error={error} stale={stale}
    cancel={() => {if (!busy) close()}} confirm={() => void confirm()}/>
}

export function SkillActions({item, edit, submission, admin, request}: {
  item: ChatSkill; edit: () => void; submission?: SubmissionStatus; admin: boolean; request: (pending: PendingSkillAction) => void
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState(false)
  const candidate = 'enabledFor' in item
  const workspace = 'description' in item

  function choose(action: 'edit' | PendingSkillAction) {
    anchor.current?.focus({preventScroll:true})
    setMenu(false)
    if (action === 'edit') edit()
    else request(action)
  }

  return <>
    <IconButton icon={Ellipsis} ref={anchor} label="Skill actions" aria-description={item.name}
      className="skill-actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}/>
    <OverlayPresence>
      {menu && <ActionsMenu label="Skill actions" anchor={anchor.current!} close={setMenu}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose('edit')}><Pencil/>Edit</button>
        {!workspace && <>
          {(!submission || submission === 'pending') && <button type="button" role="menuitem" tabIndex={-1} disabled={submission === 'pending'}
            onClick={() => choose(candidate ? 'edit' : {item, action:admin ? 'promote' : 'suggest'})}>
            <Send/>Promote to workspace
          </button>}
          <button type="button" role="menuitem" tabIndex={-1} disabled><Copy/>Copy to team</button>
        </>}
        <button type="button" role="menuitem" tabIndex={-1} className="text-danger"
          onClick={() => choose(candidate ? {item, action:'decline'} : workspace ? {item, action:'deleteWorkspace'} : {item, action:'delete'})}>
          {candidate ? <><X/>Decline</> : <><Trash2/>Delete</>}
        </button>
      </ActionsMenu>}
    </OverlayPresence>
  </>
}
