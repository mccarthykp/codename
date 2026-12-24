import { newId } from './ids.js'
import { feedbackSkill, isPromotedSkill, skillEvent, skillNameKey, type SkillReference } from './skills.js'
import { skillLimits, type DemoState, type SkillSubmission } from './types.js'

type StoredSkills = DemoState & {
  skillTexts?: unknown
  declinedSkills?: (Omit<SkillSubmission,'decision' | 'decidedAt'> & {declinedAt:string})[]
}

// Intern repeated text only inside one saved document. These offsets are
// never skill IDs. Expanding before edits lets either copy change or disappear
// independently, and rewriting the document drops any unused instructions.
export function encodeDemo(state: DemoState) {
  const indexes = new Map<string, number>()
  const skillTexts: string[] = []
  const collections = [state.skills, state.skillCandidates, state.workspaceSkills, state.skillSubmissions]
  for (const collection of collections) {
    if (!collection) continue
    for (const item of collection) {
      const text = 'instructions' in item ? item.instructions : item.description
      const index = indexes.get(text)
      if (index === undefined) indexes.set(text, -1)
      else if (index === -1) indexes.set(text, skillTexts.push(text) - 1)
    }
  }
  if (!skillTexts.length) return JSON.stringify(state)
  function pack(item: SkillReference) {
    const textIndex = indexes.get('instructions' in item ? item.instructions : item.description)
    if (textIndex === undefined || textIndex < 0) return item
    return {...item, instructions:undefined, description:undefined, textIndex}
  }
  return JSON.stringify({...state, skillTexts, skills:state.skills.map(pack),
    skillCandidates:state.skillCandidates?.map(pack), workspaceSkills:state.workspaceSkills?.map(pack),
    skillSubmissions:state.skillSubmissions?.map(pack)})
}

export function expandSkillTexts(state: StoredSkills) {
  if (state.skillTexts === undefined) return
  if (!Array.isArray(state.skillTexts)) throw new Error('Invalid skill instructions.')
  const texts:unknown[] = state.skillTexts
  function expand(items: readonly {textIndex?:number; id:string}[] | undefined, field:'instructions' | 'description') {
    for (const item of items ?? []) {
      const index = item.textIndex
      if (index === undefined) continue
      if (!Number.isSafeInteger(index) || typeof texts[index] !== 'string') throw new Error('Missing skill instructions.')
      Object.assign(item, {[field]:texts[index]})
      delete item.textIndex
    }
  }
  expand(state.skills, 'instructions')
  expand(state.skillCandidates, 'instructions')
  expand(state.workspaceSkills, 'description')
  expand(state.skillSubmissions, 'description')
  expand(state.declinedSkills, 'description')
  delete state.skillTexts
}

// Version 4 kept only declines. Reconstruct promotions from the shared
// copy and its typed notice, never from later edits to a personal skill.
export function migrateSkillHistory(state: StoredSkills, version: number) {
  if (version >= 3 && Array.isArray(state.declinedSkills)) {
    state.skillSubmissions = state.declinedSkills.filter(item =>
      typeof item?.id === 'string' && typeof item.sourceId === 'string' && typeof item.name === 'string' &&
      typeof item.description === 'string' && item.description.trim() && Number.isFinite(Date.parse(item.declinedAt))
    ).map(({declinedAt, ...item}) => ({...item, decision:'declined', decidedAt:declinedAt}))
  }
  delete state.declinedSkills
  if (version < 4) migrateSkillLinks(state, version < 3)

  const decisions = new Map(state.skillSubmissions?.map(item => [item.id, item]))
  const published = new Map(state.workspaceSkills?.filter(isPromotedSkill).map(item => [item.id, item]))
  // Under the old move action even an admin's directly published skill
  // could appear in the queue. It never had a Relay notice.
  for (const item of state.skillCandidates ?? []) {
    if (!item.submittedBy || !state.users?.some(user => user.id === item.submittedBy && user.role === 'admin')) continue
    const {id, sourceId, name, submittedBy, submittedName, createdAt} = item
    decisions.set(id, {id, sourceId, name, description:item.instructions, submittedBy, submittedName:submittedName ?? name,
      createdAt, decision:'promoted', decidedAt:createdAt})
  }
  // Notices are newest first. Older demos could publish the same review twice
  // or remove the live copy entirely. Keep only the final decision per ID.
  for (const notice of state.notifications) {
    if (notice.kind !== 'skills' || notice.skill?.action !== 'promote') continue
    const {workspaceId:id, sourceId, name:submittedName, workspaceName:name} = notice.skill
    if (decisions.has(id) || !id || !sourceId || !name || !submittedName) continue
    const live = published.get(id)
    if (live && (live.sourceId !== sourceId || (live.submittedBy && live.submittedBy !== notice.userId))) continue
    decisions.set(id, {id, sourceId, submittedName, name, submittedBy:notice.userId,
      ...(live?.createdAt && {createdAt:live.createdAt}), decision:'promoted', decidedAt:notice.createdAt, description:live?.description ?? ''})
  }
  // Direct personal promotions produce no Relay notice.
  for (const [id, skill] of published) {
    if (decisions.has(id)) continue
    const {sourceId, name, description, submittedBy, submittedName, createdAt} = skill
    decisions.set(id, {id, sourceId, name, description, submittedBy, submittedName, createdAt,
      decision:'promoted', decidedAt:createdAt})
  }
  if (!decisions.size) return
  const history = [...decisions.values()]
  const time = (item: SkillSubmission) => Date.parse(item.decidedAt ?? '') || 0
  state.skillSubmissions = history.sort((a,b) => time(b) - time(a))
  if (state.skillCandidates) {
    const reviewed = new Set(history.map(item => item.sourceId))
    state.skillCandidates = state.skillCandidates.filter(item => !decisions.has(item.id) && !reviewed.has(item.sourceId))
  }
}

// Version 2 discarded instructions on decline. Reset that history once.
// Bind old text-only notices here, never by name during normal navigation.
function migrateSkillLinks(state: DemoState, reset: boolean) {
  const copies = [...state.skillCandidates ?? [], ...state.workspaceSkills ?? [], ...state.skillSubmissions ?? []]
  const authors = new Map(state.skills.map(item => [item.id, item.userId]))
  // Legacy chat used separate personal and workspace ID namespaces. Keep
  // existing IDs unless they collide, and update their typed links together.
  const ids = new Map<string,string>()
  for (const item of copies) {
    const oldId = item.id
    if (authors.has(oldId)) Object.assign(item, {id:newId()})
    ids.set(oldId, item.id)
  }
  state.notifications = state.notifications.filter(notice => {
    if (notice.kind !== 'skills') return true
    const event = skillEvent(notice)
    if (!event) return true
    if (event.action === 'decline') return !reset
    const id = event.action === 'promote' ? event.workspaceId : event.candidateId
    if (id !== undefined) {
      const current = ids.get(id)
      if (current === undefined) return !reset
      if (notice.skill?.action === 'suggest') notice.skill.candidateId = current
      if (notice.skill?.action === 'promote') notice.skill.workspaceId = current
      return true
    }
    const author = event.action === 'suggest' ? notice.senderId : notice.userId
    const matches = copies.filter(item => {
      if (!author || !item.sourceId || (item.submittedBy ?? authors.get(item.sourceId)) !== author) return false
      const original = item.submittedName ?? item.name
      if (original !== event.name) return false
      if (event.action === 'suggest') return item.createdAt === notice.createdAt
      return item.name === event.workspaceName && Date.parse(item.createdAt ?? '') <= Date.parse(notice.createdAt)
    })
    const [copy] = matches
    if (matches.length !== 1 || !copy.sourceId) return !reset
    const source = {name:event.name, sourceId:copy.sourceId}
    notice.skill = event.action === 'suggest' ? {...source, action:'suggest', candidateId:copy.id}
      : {...source, action:'promote', workspaceId:copy.id, workspaceName:event.workspaceName}
    return true
  })

  // The old check allowed names differing only by whitespace or Unicode form.
  // Preserve both records and their links. Never rename a pending review.
  const personal = new Map<string,Set<string>>()
  for (const item of state.skills) {
    const used = personal.get(item.userId) ?? new Set<string>()
    item.name = uniqueName(item.name, used)
    personal.set(item.userId, used)
  }
  const shared = new Set([skillNameKey(feedbackSkill.name)])
  if (state.workspaceSkills) state.workspaceSkills = state.workspaceSkills.map(item => {
    const name = uniqueName(item.name, shared)
    return name === item.name ? item : {...item, name}
  })
}

function uniqueName(original: string, used: Set<string>) {
  let name = original
  for (let n = 2; used.has(skillNameKey(name)); n++) {
    const suffix = ' (' + n + ')'
    const end = skillLimits.name - suffix.length
    const splitPair = (original.codePointAt(end - 1) ?? 0) > 0xffff
    name = original.slice(0, splitPair ? end - 1 : end).trimEnd() + suffix
  }
  used.add(skillNameKey(name))
  return name
}
