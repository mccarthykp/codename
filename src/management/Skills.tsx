import { useState, useSyncExternalStore } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { feedbackSkill, repository, skillLimits, type AgentSkill } from '../core'
import { OverlayPresence } from '../shell/OverlayPresence'
import { Dialog, Feedback, messageOf } from './shared'

const getSkills = () => repository.getSnapshot().skills

export function Skills({actorId, edit}: {actorId: string; edit: (skill: AgentSkill | 'new') => void}) {
  const skills = useSyncExternalStore(repository.subscribe, getSkills).filter(skill => skill.userId === actorId)
  return <>
    <p className="agent-settings-description">Reusable prompts auto-selected by the agent or invoked via slash commands</p>
    <div className="settings-card settings-list skills-list">
      <div className="setting-toggle-row">
        <div><strong>{feedbackSkill.name}</strong><small>{feedbackSkill.instructions}</small></div>
        <small>Workspace</small>
      </div>
      {skills.map(skill => <button key={skill.id} data-skill-id={skill.id} className="mg-add-trigger"
        onClick={() => edit(skill)}>
        <span>{skill.name}</span><ChevronRight aria-hidden="true" size={16} />
      </button>)}
      <button className="mg-add-trigger" aria-label="Create skill" onClick={() => edit('new')}>
        <span>Add skill</span><Plus aria-hidden="true" size={16} />
      </button>
    </div>
  </>
}

export function SkillEditor({actorId, skill, done}: {actorId: string; skill: AgentSkill | null; done: () => void}) {
  const [name, setName] = useState(skill?.name ?? '')
  const [instructions, setInstructions] = useState(skill?.instructions ?? '')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(remove = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(actorId, remove && skill
        ? {type:'deleteSkill', id:skill.id}
        : {type:'saveSkill', id:skill?.id, name, instructions})
      done()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  function cancelDelete() {
    if (busy) return
    setError('')
    setConfirming(false)
  }

  return <>
    <form className="mg skill-editor" aria-label={skill ? 'Edit skill' : 'Create skill'} onSubmit={event => {event.preventDefault(); void submit()}}
      onChange={() => setError('')}>
      <input name="name" aria-label="Skill name" placeholder="Skill name" required maxLength={skillLimits.name}
        autoComplete="off" value={name} onChange={event => setName(event.target.value)} />
      <textarea className="settings-card" aria-label="Instructions" placeholder="Add instructions..." required
        maxLength={skillLimits.instructions} value={instructions} onChange={event => setInstructions(event.target.value)} />
      {!confirming && <Feedback error={error} />}
      <div className="mg-actions">
        {skill && <button type="button" className="mg-btn danger" disabled={busy}
          onClick={() => {setError(''); setConfirming(true)}}>Delete</button>}
        <button type="button" className="mg-btn" disabled={busy} onClick={done}>Cancel</button>
        <button type="submit" className="mg-btn primary" disabled={busy}>{skill ? 'Save' : 'Create'}</button>
      </div>
    </form>
    <OverlayPresence>
      {confirming && skill && <Dialog title="Delete skill?" confirmation close={cancelDelete}>
        <p className="mg-description">“{skill.name}” and its instructions will be deleted.</p>
        <Feedback error={error} />
        <div className="mg-actions">
          <button type="button" className="mg-btn" disabled={busy} onClick={cancelDelete}>Cancel</button>
          <button type="button" className="mg-btn danger" disabled={busy} onClick={() => void submit(true)}>Delete skill</button>
        </div>
      </Dialog>}
    </OverlayPresence>
  </>
}
