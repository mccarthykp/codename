import { fold, fuzzySearch } from './search.js'
import type { AgentSkill, SkillCandidate, WorkspaceSkill } from './types.js'

// The built-in is independent of stored workspace data and personal skill edits.
export const feedbackSkill: WorkspaceSkill = {
  id: 'workspace:feedback',
  name: 'Feedback',
  createdAt: '2026-12-17T20:44:33Z',
  description: 'Share feedback with the codename team.',
}

export type ChatSkill = AgentSkill | WorkspaceSkill | SkillCandidate

export function isBuiltInSkill(id: string) {
  return id === feedbackSkill.id || 'workspace:' + id === feedbackSkill.id
}

export function isPromotedSkill(skill: WorkspaceSkill): skill is WorkspaceSkill & {sourceId: string} {
  return !isBuiltInSkill(skill.id) && typeof skill.sourceId === 'string' && skill.sourceId.length > 0
}

// Settings and commands use stored IDs. Only chat tags need a workspace prefix.
export function workspaceSkills(shared: readonly WorkspaceSkill[] = []): WorkspaceSkill[] {
  return [feedbackSkill, ...shared.filter(item => !isBuiltInSkill(item.id))]
}

export function availableSkills(skills: readonly AgentSkill[], userId: string, shared?: readonly WorkspaceSkill[],
  candidates: readonly SkillCandidate[] = []): ChatSkill[] {
  const previews = candidates.filter(item => !isBuiltInSkill(item.id) && item.enabledFor.includes(userId))
    .map(item => ({...item, id:'workspace:' + item.id}))
  const workspace = workspaceSkills(shared).map(item => item === feedbackSkill ? item : {...item, id:'workspace:' + item.id})
  return [...skills.filter(skill => skill.userId === userId), ...previews, ...workspace]
}

// Only an actual two-letter start hides the settings shortcut. A fuzzy
// match on initials or on a later word still leaves it available.
export function matchesSkillStart(items: ChatSkill[], value: string) {
  const [first, second] = fold(value)
  return !!second && items.some(skill => fold(skill.name).startsWith(first + second))
}

export function searchSkills(items: ChatSkill[], value: string, recent: readonly string[] = []) {
  const query = fold(value)
  const choices = items.map(skill => {
    const index = recent.indexOf(skill.id)
    return {skill, terms:[fold(skill.name)], recency:index < 0 ? recent.length : index}
  })
  return fuzzySearch(choices, query, (a, b, cost) => {
    if (!query) {
      // Browse personal skills first, with workspace skills below them.
      const scope = Number('userId' in b.skill) - Number('userId' in a.skill)
      if (scope) return scope
    }
    if (query && cost === 0 && (a.skill === feedbackSkill || b.skill === feedbackSkill)) {
      return Number(b.skill === feedbackSkill) - Number(a.skill === feedbackSkill)
    }
    return a.recency - b.recency || a.terms[0].localeCompare(b.terms[0])
  }).map(row => row.skill)
}
