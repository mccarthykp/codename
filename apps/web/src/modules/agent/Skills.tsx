import { SettingsGroup, AddRow } from '../../design/workflows'
import { Button, StatusBadge } from '../../design/controls'
import { useId, useRef, useState, useSyncExternalStore } from 'react'
import { elapsed, feedbackSkill, isPromotedSkill, repository, skillLimits, skillSubmissions, workspaceSkills, type WorkspaceSkill, type ChatSkill, type SkillReference, type Command, type User } from '../../core'
import { submissionLabel, type SubmissionStatus } from './skillLabels'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { SettingToggleRow } from '../../shell/SettingToggleRow'
import { useMinuteClock } from '../../shell/useMinuteClock'
import { ConfirmSkillAction, SkillActions, SkillConfirmation, type PendingSkillAction, type SkillDecision } from './SkillActions'
import { Feedback, messageOf } from '../../management/shared'

const getWorkspaceSkills = () => repository.getSnapshot().workspaceSkills
const getCandidates = () => repository.getSnapshot().skillCandidates

export type SkillEntry = SkillReference | {workspace: WorkspaceSkill} | 'new' | 'new-workspace'
type OpenItem = (item: SkillEntry) => void
type EditorAction = Exclude<SkillDecision, 'suggest'>

function skillItem(entry: SkillEntry) {
  return typeof entry === 'string' ? null : 'workspace' in entry ? entry.workspace : entry
}

export function skillReturnFocus(entry: SkillEntry, admin: boolean) {
  const item = skillItem(entry)
  const workspace = entry === 'new-workspace' || (item && !('userId' in item))
  const fallback = admin && workspace ? '[data-add-skill="workspace"]' : '[data-add-skill="personal"]'
  if (!item) return {trigger:fallback, fallback}
  // A live publication and its read-only history share the same ID. A
  // candidate can transition to either row while its editor is open.
  const scope = 'decision' in item ? '[data-submission]' : 'description' in item ? ':not([data-submission])' : ''
  return {trigger:`[data-skill-id="${CSS.escape(item.id)}"]${scope}`, fallback}
}

// Readers follow live changes. Editors and confirmations keep the opened
// version so an update from another tab cannot silently replace their target.
export function useSkillEntry(entry: SkillEntry | null, actorId: string, admin: boolean) {
  const existing = entry && typeof entry === 'object'
  const reading = existing && 'description' in entry && entry !== feedbackSkill
  const state = useSyncExternalStore(repository.subscribe, () => reading ? repository.getSnapshot() : null)
  if (reading && state) {
    if ('decision' in entry) return skillSubmissions(state, actorId).find(skill => skill.id === entry.id) ?? null
    return state.workspaceSkills?.find(skill => skill.id === entry.id)
      ?? {id:entry.id, name:'Skill unavailable', description:'This skill is no longer in the workspace.'}
  }
  if (!admin && (entry === 'new-workspace' || (existing && ('workspace' in entry || 'enabledFor' in entry)))) return null
  return entry
}

function useSkillConflict(item?: ChatSkill | null) {
  const current = useSyncExternalStore(repository.subscribe, () => {
    if (!item || 'userId' in item) return
    const collection = 'description' in item ? getWorkspaceSkills() : getCandidates()
    return collection?.find(skill => skill.id === item.id)
  })
  if (!item || 'userId' in item) return ''
  if (!current) return 'This skill is no longer available here. Return to Skills to see the current list.'
  return (current.revision ?? 0) === (item.revision ?? 0) ? '' : 'This skill has changed. Reopen it from Skills to review the latest version.'
}

export function skillTitle(entry: SkillEntry) {
  if (entry === 'new') return 'Create skill'
  if (entry === 'new-workspace') return 'Create workspace skill'
  if ('workspace' in entry) return 'Edit workspace skill'
  if ('description' in entry) return entry.name
  return 'enabledFor' in entry ? 'Review skill' : 'Edit skill'
}

function SkillButton({item, status, active, now, open}: {
  item: SkillReference; status: string; active: boolean; now: number; open: OpenItem
}) {
  // Opaque skill IDs can contain whitespace. Keep ARIA references independent.
  const id = useId()
  const history = 'decision' in item
  const date = history ? item.decidedAt : item.createdAt
  const time = Date.parse(date ?? '')
  const label = history ? submissionLabel[item.decision] : 'Created'
  return <div className="skill-open">
    <span id={id + '-name'}>{history ? item.submittedName ?? item.name : item.name}</span>
    <small id={id + '-details'}>
      {Number.isFinite(time) ? <time dateTime={date}>{label} {elapsed(time, now, true)}</time>
        : history ? label : 'Creation date unavailable'}
      {status && ' · ' + status}
    </small>
    {history && <span className="skill-status" id={id + '-status'}>
      <StatusBadge tone={active ? 'success' : 'neutral'}>{active ? 'Active' : 'Inactive'}</StatusBadge>
    </span>}
    <button type="button" data-skill-id={item.id} data-submission={history || undefined} onClick={() => open(item)}
      aria-labelledby={id + '-name'} aria-describedby={id + '-details' + (history ? ' ' + id + '-status' : '')}/>
  </div>
}

export function Skills({actorId, open, membersForReview}: {actorId: string; open: OpenItem; membersForReview?: User[]}) {
  const state = useSyncExternalStore(repository.subscribe, repository.getSnapshot)
  const skills = state.skills.filter(skill => skill.userId === actorId)
  const workspace = workspaceSkills(state.workspaceSkills)
  const candidates = state.skillCandidates ?? []
  const history = skillSubmissions(state, actorId)
  const active = new Set(workspace.map(skill => skill.id))
  const submissions = new Map<string, SubmissionStatus>()
  for (const item of candidates) {
    if (item.submittedBy === actorId) submissions.set(item.sourceId, 'pending')
  }
  // Legacy data can contain more than one decision. Use the newest one.
  for (const item of history) {
    if (item.submittedBy === actorId && !submissions.has(item.sourceId)) submissions.set(item.sourceId, item.decision)
  }
  const now = useMinuteClock()
  const list = useRef<HTMLDivElement>(null)
  const restore = useRef<ReturnType<typeof skillReturnFocus>>()
  const [decision, setDecision] = useState<PendingSkillAction>()
  const conflict = useSkillConflict(decision?.item)

  function closeConfirmation() {
    if (decision) restore.current = skillReturnFocus(decision.item, !!membersForReview)
    setDecision(undefined)
  }
  function restoreFocus() {
    const root = list.current
    if (!root || !restore.current) return
    const {trigger, fallback} = restore.current
    restore.current = undefined
    // The native dialog restores a surviving trigger. Moves and deletions
    // remove it, so focus the destination or the group's Add skill control.
    if (!root.contains(document.activeElement)) {
      const button = root.querySelector<HTMLButtonElement>(trigger) ?? root.querySelector<HTMLButtonElement>(fallback)
      button?.focus()
    }
  }

  function row(item: SkillReference) {
    const candidate = 'enabledFor' in item
    const shared = 'description' in item
    const sender = (candidate || shared) && membersForReview?.find(user => user.id === item.submittedBy)
    const submission = 'userId' in item ? submissions.get(item.id) : undefined
    let status = submission ? submissionLabel[submission] : sender ? 'From ' + sender.name : candidate ? 'From a workspace member' : ''
    if (candidate && item.enabledFor.includes(actorId)) status += ' · Enabled for me'
    return <div className="skill-row" key={item.id}>
      <SkillButton item={item} status={status} active={'decision' in item && item.decision === 'promoted' && active.has(item.id)} now={now} open={open}/>
      {(!shared || (membersForReview && isPromotedSkill(item))) && <SkillActions admin={!!membersForReview} item={item}
        request={setDecision} edit={() => open(shared ? {workspace:item} : item)} submission={submission}/>}
    </div>
  }

  function addRow(scope: 'personal' | 'workspace') {
    return <AddRow label="Add skill" data-add-skill={scope}
      onClick={() => open(scope === 'workspace' ? 'new-workspace' : 'new')}/>
  }

  return <div className="agent-skills" ref={list}>
    <p className="agent-settings-description">Type / in chat to use a saved set of instructions.</p>
    <SettingsGroup title="Personal">
      {skills.map(row)}
      {addRow('personal')}
    </SettingsGroup>
    <SettingsGroup title="Workspace">
      {workspace.map(row)}
      {membersForReview && addRow('workspace')}
    </SettingsGroup>
    {membersForReview && <SettingsGroup title="Promotion candidates">
      {candidates.length ? candidates.map(row) : <p className="skill-empty">No skills awaiting review</p>}
    </SettingsGroup>}
    <SettingsGroup title="History">
      {history.length ? history.map(row) : <p className="skill-empty">No reviewed skills yet</p>}
    </SettingsGroup>
    <OverlayPresence onExited={restoreFocus}>
      {decision && <ConfirmSkillAction pending={decision} actorId={actorId} close={closeConfirmation} stale={conflict}/>}
    </OverlayPresence>
  </div>
}

export function SkillEditor({actorId, entry, done}: {
  actorId: string; entry: Exclude<SkillEntry, WorkspaceSkill>; done: () => void
}) {
  const skill = skillItem(entry)
  const workspace = typeof entry === 'object' && 'workspace' in entry ? entry.workspace : null
  const [name, setName] = useState(skill?.name ?? '')
  const [instructions, setInstructions] = useState(skill ? 'description' in skill ? skill.description : skill.instructions : '')
  const candidate = skill && 'enabledFor' in skill ? skill : null
  const conflict = useSkillConflict(skill)
  const [enabled, setEnabled] = useState(candidate?.enabledFor.includes(actorId) ?? false)
  const [confirming, setConfirming] = useState<EditorAction>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function request(action?: EditorAction) {
    setError('')
    setConfirming(action)
  }

  function commandFor(action?: EditorAction): Command {
    if (workspace) {
      const {id, revision = 0} = workspace
      if (action === 'deleteWorkspace') return {type:'deleteWorkspaceSkill', id, revision}
      return {type:'editWorkspaceSkill', id, revision, name, instructions}
    }
    if (candidate) {
      const {id, revision} = candidate
      if (action === 'decline') return {type:'declineSkill', id, revision}
      return {type:'reviewSkill', id, revision, name, instructions, enabled, publish:action === 'promote'}
    }
    if (entry === 'new-workspace') return {type:'createWorkspaceSkill', name, instructions}
    if (action === 'delete' && skill) return {type:'deleteSkill', id:skill.id}
    return {type:'saveSkill', id:skill?.id, name, instructions}
  }

  async function submit(action?: EditorAction) {
    if (busy || conflict) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(actorId, commandFor(action))
      done()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  return <>
    <form className="mg skill-editor" aria-label={skillTitle(entry)} onSubmit={event => {event.preventDefault(); void submit()}}
      onChange={() => setError('')}>
      {(entry === 'new-workspace' || workspace) && <p className="agent-settings-description">Everyone with Agent access can use this workspace skill.</p>}
      <input name="name" aria-label="Skill name" placeholder="Skill name" required maxLength={skillLimits.name}
        autoComplete="off" value={name} onChange={event => setName(event.target.value)} />
      <textarea className="settings-card" aria-label="Instructions" placeholder="Add instructions..." required
        maxLength={skillLimits.instructions} value={instructions} onChange={event => setInstructions(event.target.value)} />
      {candidate && <div className="settings-card">
        <SettingToggleRow title="Enable for me" description="Save to use this copy in your chats before promoting it."
          checked={enabled} onChange={() => setEnabled(value => !value)}/>
      </div>}
      {!confirming && !busy && <Feedback error={conflict || error} />}
      <div className={candidate ? 'mg-actions review-actions' : 'mg-actions'}>
        {skill && <Button pill type="button" variant="destructive" disabled={busy || !!conflict}
          onClick={() => request(candidate ? 'decline' : workspace ? 'deleteWorkspace' : 'delete')}>{candidate ? 'Decline' : 'Delete'}</Button>}
        <Button pill type="button" variant="outline" disabled={busy} onClick={done}>Cancel</Button>
        <Button pill type="submit" variant={candidate ? 'outline' : 'primary'} disabled={busy || !!conflict}>{skill ? 'Save' : 'Create'}</Button>
        {candidate && <Button pill type="button" variant="primary" disabled={busy || !!conflict}
          onClick={() => request('promote')}>Promote to workspace</Button>}
      </div>
    </form>
    <OverlayPresence>
      {confirming && skill && <SkillConfirmation action={confirming} busy={busy} error={error} stale={conflict}
        name={confirming === 'promote' ? name.trim() : skill.name}
        cancel={() => {if (!busy) request()}} confirm={() => void submit(confirming)}/>}
    </OverlayPresence>
  </>
}
