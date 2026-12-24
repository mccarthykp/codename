import { fold, fuzzySearch } from './search.js'
import { canUseAgent, isWorkspaceAdmin } from './access.js'
import type { AgentSkill, DemoState, SkillCandidate, SkillEvent, SkillNotice, SkillSubmission, WorkspaceSkill } from './types.js'

// The built-in is independent of stored workspace data and personal skill edits.
export const feedbackSkill: WorkspaceSkill = {
  id: 'workspace:feedback',
  name: 'Feedback',
  createdAt: '2026-12-17T20:44:33Z',
  description: 'Share feedback with the codename team.',
}

export type ChatSkill = AgentSkill | WorkspaceSkill | SkillCandidate
export type SkillReference = ChatSkill | SkillSubmission

export function skillSubmissions(state: DemoState, userId: string): readonly SkillSubmission[] {
  if (!canUseAgent(state, userId)) return []
  const history = state.skillSubmissions ?? []
  return isWorkspaceAdmin(state, userId) ? history : history.filter(item => item.submittedBy === userId)
}

// Older demo notices contain only a generated sentence. Never fall back
// to matching names if the event records a specific copy.
export function skillEvent(notice:SkillNotice) {
  if (notice.skill) return notice.skill
  const suggested = /^Suggested “(.+)” for the workspace\.$/.exec(notice.message)
  if (suggested) return {action:'suggest',name:suggested[1],sourceId:undefined,candidateId:undefined} as const
  const declined = /^Declined promotion for “(.+)”\.$/.exec(notice.message)
  if (declined) return {action:'decline',name:declined[1],sourceId:undefined} as const
  const promoted = /^Promoted “(.+?)” to the workspace(?: as “(.+)”)?\.$/.exec(notice.message)
  if (promoted) return {action:'promote',name:promoted[1],sourceId:undefined,
    workspaceId:undefined,workspaceName:promoted[2] ?? promoted[1]} as const
  return undefined
}

export type SkillNoticeLink = {skillNoticeId:string; skillId:string}
export type SkillNoticePart = {text:string; pill?:true}

// Compose the stored alert, preview, searchable text and inline buttons
// from the same parts. The original label stays as it was at submission.
export function skillNoticeParts(event:Pick<SkillEvent,'action'|'name'> & {workspaceName?:string}, actor?:string):SkillNoticePart[] {
  const original = {text:event.name,pill:true} as const
  if (event.action === 'suggest') {
    return [{text:actor ? actor + ' suggested ' : 'Suggested '},original,{text:' for the workspace.'}]
  }
  if (event.action === 'decline') return [original,{text:' was declined for the workspace.'}]
  if (event.workspaceName && event.workspaceName !== event.name) {
    return [original,{text:' was promoted to the workspace as '},{text:event.workspaceName,pill:true},{text:'.'}]
  }
  return [original,{text:' was promoted to the workspace.'}]
}

// The author keeps personal links for their own suggestion and decline.
// Both parties follow the same promoted copy, even after it leaves Workspace.
export function noticeSkill(state:DemoState, userId:string, notice:SkillNotice):SkillReference | undefined {
  const event = notice.skill
  if (!event || !canUseAgent(state,userId)) return
  const author = event.action === 'suggest' ? notice.senderId : notice.userId
  const reviewer = event.action === 'suggest' ? notice.userId : notice.senderId
  if (author === userId && event.action !== 'promote') {
    return state.skills.find(item => item.userId === userId && item.id === event.sourceId)
  }
  if (!author || event.action === 'decline') return
  if (author !== userId && (reviewer !== userId || !isWorkspaceAdmin(state,userId))) return

  const id = event.action === 'suggest' ? event.candidateId : event.workspaceId
  const matches = (item:Pick<WorkspaceSkill,'id'|'sourceId'|'submittedBy'>) =>
    item.id === id && item.sourceId === event.sourceId && item.submittedBy === author
  const candidate = event.action === 'suggest' ? state.skillCandidates?.find(matches) : undefined
  return candidate ?? state.workspaceSkills?.find(item => matches(item) && isPromotedSkill(item)) ??
    skillSubmissions(state,userId).find(item => matches(item) && (event.action === 'suggest' || item.decision === 'promoted'))
}

// Compare the whole name within its own namespace. Search is deliberately
// fuzzier and must never decide identity or which link to open.
export function skillNameKey(name:string) {
  return name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
}

export function isBuiltInSkill(id: string) {
  return id === feedbackSkill.id || id === 'feedback'
}

export function isPromotedSkill(skill: WorkspaceSkill | SkillSubmission): skill is WorkspaceSkill & {sourceId: string} {
  return !('decision' in skill) && !isBuiltInSkill(skill.id) && typeof skill.sourceId === 'string' && skill.sourceId.length > 0
}

export function workspaceSkills(shared: readonly WorkspaceSkill[] = []): WorkspaceSkill[] {
  return [feedbackSkill, ...shared.filter(item => !isBuiltInSkill(item.id))]
}

export function availableSkills(state: DemoState, userId: string): ChatSkill[] {
  if (!canUseAgent(state, userId)) return []
  const personal = state.skills.filter(item => item.userId === userId)
  const previews = isWorkspaceAdmin(state, userId)
    ? state.skillCandidates?.filter(item => !isBuiltInSkill(item.id) && item.enabledFor.includes(userId)) ?? []
    : []
  return [...personal, ...previews, ...workspaceSkills(state.workspaceSkills)]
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
