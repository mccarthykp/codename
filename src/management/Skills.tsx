import { SettingsGroup, AddRow } from '../design/workflows'
import { Button } from '../design/controls'
import { useId, useState, useSyncExternalStore } from 'react'
import { elapsed, repository, skillLimits, workspaceSkills, type WorkspaceSkill, type AgentSkill, type Command, type SkillCandidate, type User } from '../core'
import { OverlayPresence } from '../shell/OverlayPresence'
import { SettingToggleRow } from '../shell/SettingToggleRow'
import { useMinuteClock } from '../shell/useMinuteClock'
import { SkillActions, SkillConfirmation, type SkillDecision } from './SkillActions'
import { Feedback, messageOf } from './shared'

const getSkills = () => repository.getSnapshot().skills
const getWorkspaceSkills = () => repository.getSnapshot().workspaceSkills
const getCandidates = () => repository.getSnapshot().skillCandidates

type LibraryItem = AgentSkill | WorkspaceSkill | SkillCandidate
export type SkillEntry = LibraryItem | 'new' | 'new-workspace'
type OpenItem = (item: SkillEntry) => void
type EditorAction = Exclude<SkillDecision, 'suggest'>

export function skillTitle(entry: SkillEntry) {
  if (entry === 'new') return 'Create skill'
  if (entry === 'new-workspace') return 'Create workspace skill'
  if ('description' in entry) return entry.name
  return 'submittedBy' in entry ? 'Review skill' : 'Edit skill'
}

function SkillButton({item, status, now, open}: {item: LibraryItem; status: string; now: number; open: OpenItem}) {
  // A stored skill id can contain whitespace or be shared across collections.
  const id = useId()
  const created = Date.parse(item.createdAt ?? '')
  return <div className="skill-open">
    <span id={id + '-name'}>{item.name}</span>
    <small id={id + '-details'}>
      {Number.isFinite(created) ? <time dateTime={item.createdAt}>Created {elapsed(created, now, true)}</time>
        : 'Creation date unavailable'}
      {status && ' · ' + status}
    </small>
    <button type="button" data-entry-id={item.id} onClick={() => open(item)}
      aria-labelledby={id + '-name'} aria-describedby={id + '-details'}/>
  </div>
}

export function Skills({actorId, open, membersForReview}: {actorId: string; open: OpenItem; membersForReview?: User[]}) {
  const skills = useSyncExternalStore(repository.subscribe, getSkills).filter(skill => skill.userId === actorId)
  const workspace = workspaceSkills(useSyncExternalStore(repository.subscribe, getWorkspaceSkills))
  const candidates = useSyncExternalStore(repository.subscribe, getCandidates) ?? []
  const pending = new Set(candidates.filter(item => item.submittedBy === actorId).map(item => item.sourceId))
  const published = new Set(workspace.map(skill => skill.sourceId))
  const now = useMinuteClock()

  function row(item: LibraryItem) {
    const candidate = 'submittedBy' in item
    const sender = candidate && membersForReview?.find(user => user.id === item.submittedBy)
    let status = ''
    if (candidate) {
      status = 'From ' + (sender ? sender.name : 'a workspace member')
      if (item.enabledFor.includes(actorId)) status += ' · Enabled for me'
    } else if (pending.has(item.id)) status = 'Sent for review'
    else if (published.has(item.id)) status = 'Promoted'
    return <div className="skill-row" key={item.id}>
      <SkillButton item={item} status={status} now={now} open={open}/>
      {'instructions' in item && <SkillActions admin={!!membersForReview} actorId={actorId} item={item} edit={() => open(item)}
        submitted={pending.has(item.id) || published.has(item.id)}/>}
    </div>
  }

  function addRow(scope: 'personal' | 'workspace') {
    return <AddRow label="Add skill" data-add-skill={scope}
      onClick={() => open(scope === 'workspace' ? 'new-workspace' : 'new')}/>
  }

  return <div className="agent-skills">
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
  </div>
}

export function SkillEditor({actorId, entry, done}: {
  actorId: string; entry: Exclude<SkillEntry, WorkspaceSkill>; done: () => void
}) {
  const skill = typeof entry === 'string' ? null : entry
  const [name, setName] = useState(skill?.name ?? '')
  const [instructions, setInstructions] = useState(skill?.instructions ?? '')
  const candidate = skill && 'submittedBy' in skill ? skill : null
  const [enabled, setEnabled] = useState(candidate?.enabledFor.includes(actorId) ?? false)
  const [confirming, setConfirming] = useState<EditorAction>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function request(action?: EditorAction) {
    setError('')
    setConfirming(action)
  }

  function commandFor(action?: EditorAction): Command {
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
    if (busy) return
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
      {entry === 'new-workspace' && <p className="agent-settings-description">Everyone with Agent access can use this workspace skill.</p>}
      <input name="name" aria-label="Skill name" placeholder="Skill name" required maxLength={skillLimits.name}
        autoComplete="off" value={name} onChange={event => setName(event.target.value)} />
      <textarea className="settings-card" aria-label="Instructions" placeholder="Add instructions..." required
        maxLength={skillLimits.instructions} value={instructions} onChange={event => setInstructions(event.target.value)} />
      {candidate && <div className="settings-card">
        <SettingToggleRow title="Enable for me" description="Save to use this copy in your chats before promoting it."
          checked={enabled} onChange={() => setEnabled(value => !value)}/>
      </div>}
      {!confirming && <Feedback error={error} />}
      <div className={candidate ? 'mg-actions review-actions' : 'mg-actions'}>
        {skill && <Button pill type="button" variant="destructive" disabled={busy}
          onClick={() => request(candidate ? 'decline' : 'delete')}>{candidate ? 'Decline' : 'Delete'}</Button>}
        <Button pill type="button" variant="outline" disabled={busy} onClick={done}>Cancel</Button>
        <Button pill type="submit" variant={candidate ? 'outline' : 'primary'} disabled={busy}>{skill ? 'Save' : 'Create'}</Button>
        {candidate && <Button pill type="button" variant="primary" disabled={busy}
          onClick={() => request('promote')}>Promote to workspace</Button>}
      </div>
    </form>
    <OverlayPresence>
      {confirming && skill && <SkillConfirmation action={confirming} busy={busy} error={error}
        name={confirming === 'promote' ? name.trim() : skill.name}
        cancel={() => {if (!busy) request()}} confirm={() => void submit(confirming)}/>}
    </OverlayPresence>
  </>
}
