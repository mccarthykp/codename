import { useCallback, useState } from 'react'
import { Box, ChartNoAxesColumn, Cpu } from 'lucide-react'
import { canUseAgent, noticeSkill, repository, type SkillNoticeLink, type State } from '../../core'
import { skillDescription, submissionLabel } from './skillLabels'
import { AgentSettings } from './AgentSettings'
import { useModelAdmin } from './modelAdmin'
import { AgentUsage } from './AgentUsage'
import { SkillEditor, Skills, skillReturnFocus, skillTitle, useSkillEntry, type SkillEntry } from './Skills'

export const agentSections = [
  { title: 'Agent', tabs: [
    { name: 'Skills', icon: Box, keywords: 'personal skills workspace skills promotion candidates previously submitted skills promoted declined history reusable prompts instructions slash feedback codename' },
    { name: 'Workspace model', icon: Cpu, keywords: 'agent models codename provider connection openai chatgpt anthropic claude api key allowance spending roles limits budget' },
    { name: 'Usage', icon: ChartNoAxesColumn, keywords: 'workspace models requests tokens users spend costs' },
  ] },
] as const

export function useAgentSettings(state: State, userId: string, permanentAdmin: boolean,
  selected: string | null, initialPage: string | SkillNoticeLink) {
  const [agentEntry, setAgentEntry] = useState<SkillEntry | null>(() => {
    if (typeof initialPage !== 'object') return null
    // A cold Settings load may finish after the skill moved or access changed.
    const current = repository.getSnapshot()
    const notice = current.notifications.find(item => item.id === initialPage.skillNoticeId)
    const skill = notice?.kind === 'skills' && noticeSkill(current,userId,notice)
    return skill && skill.id === initialPage.skillId ? skill : null
  })
  const agentAccess = canUseAgent(state, userId)
  const models = useModelAdmin(state,userId,permanentAdmin,selected === 'Usage')
  const usageModel = permanentAdmin && models.data?.canReadUsage && (Object.keys(models.data.providers).length || models.data.usage.length) ? models.data : null
  const reset = useCallback(() => setAgentEntry(null), [])
  const entry = useSkillEntry(selected === 'Skills' && agentAccess ? agentEntry : null, userId, permanentAdmin)
  const reading = entry !== null && typeof entry === 'object' && 'description' in entry
  return {
    visible: (name: string) => {
      if (name === 'Skills') return agentAccess
      if (name === 'Workspace model') return permanentAdmin && models.data?.canManage !== false
      if (name === 'Usage') return usageModel !== null
      return true
    },
    reset,
    lostAccess: !!agentEntry && !entry,
    detail: entry && {
      title: skillTitle(entry),
      label: entry === 'new' || entry === 'new-workspace' ? 'Add skill' : undefined,
      reading,
      editing: !reading,
      returnFocus: skillReturnFocus(entry, permanentAdmin),
    },
    render: (current: string, returnToList: () => void) => <>
        {entry && (reading
          ? <>
            {'decision' in entry && <p className="agent-settings-description">History · {submissionLabel[entry.decision]}</p>}
            <p className="settings-card agent-reference">{skillDescription(entry)}</p>
          </>
          : <SkillEditor actorId={userId} entry={entry} done={returnToList} />)}
        {!entry && current === 'Skills' && <Skills key={String(permanentAdmin)} actorId={userId} open={setAgentEntry} membersForReview={permanentAdmin ? state.users : undefined} />}
        {permanentAdmin && current === 'Workspace model' &&
          <AgentSettings admin={models} />}
        {usageModel && current === 'Usage' && <AgentUsage state={state} model={usageModel} refresh={models.load} />}
    </>,
  }
}
