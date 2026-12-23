import { feedbackSkill, skillEvent, skillNameKey, type SkillReference } from './skills.js'
import { skillLimits, type DemoState } from './types.js'

// Intern repeated text only inside one saved document. These offsets are
// never skill IDs. Expanding before edits lets either copy change or disappear
// independently, and rewriting the document drops any unused instructions.
export function encodeDemo(state: DemoState) {
  const indexes = new Map<string, number>()
  const skillTexts: string[] = []
  const collections = [state.skills, state.skillCandidates, state.workspaceSkills, state.declinedSkills]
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
    declinedSkills:state.declinedSkills?.map(pack)})
}

export function expandSkillTexts(state: DemoState & {skillTexts?: unknown}) {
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
  expand(state.declinedSkills, 'description')
  delete state.skillTexts
}

// Version 2 discarded instructions on decline. Reset that history once.
// Bind old text-only notices here, never by name during normal navigation.
export function migrateSkillHistory(state: DemoState, reset: boolean) {
  if (reset) delete state.declinedSkills
  const copies = [...state.skillCandidates ?? [], ...state.workspaceSkills ?? [], ...state.declinedSkills ?? []]
  const authors = new Map(state.skills.map(item => [item.id, item.userId]))
  // Legacy chat used separate personal and workspace ID namespaces. Keep
  // existing IDs unless they collide, and update their typed links together.
  const ids = new Map<string,string>()
  for (const item of copies) {
    const oldId = item.id
    if (authors.has(oldId)) Object.assign(item, {id:crypto.randomUUID()})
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
