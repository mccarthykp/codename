import type { AgentSkill } from './types.js'

// Built-ins are shared definitions. They never become editable personal records.
export const feedbackSkill = {
  id: 'workspace:feedback',
  name: 'Feedback',
  instructions: 'Share feedback with codename about any part of the platform. Describe what happened and what you would like to improve.',
} as const

export type ChatSkill = AgentSkill | typeof feedbackSkill

export function availableSkills(skills: AgentSkill[], userId: string): ChatSkill[] {
  return [feedbackSkill, ...skills.filter(skill => skill.userId === userId)]
}

function fold(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim()
}

// Only an actual two-letter start hides the settings shortcut. A fuzzy
// match on initials or on a later word still leaves it available.
export function matchesSkillStart(items: ChatSkill[], value: string) {
  const [first, second] = fold(value)
  return !!second && items.some(skill => fold(skill.name).startsWith(first + second))
}

// Rank exact names, prefixes and contained phrases ahead of skipped letters.
// Prefer compact matches and word initials, e.g. "po" for "Purchase orders".
function matchCost(name: string, query: string) {
  if (!query || name === query) return 0
  const start = name.indexOf(query)
  if (start === 0) return 1
  if (start > 0) return 2
  let next = 0, cost = 3
  for (const letter of query) {
    const position = name.indexOf(letter, next)
    if (position < 0) return Infinity
    if (position !== next) cost += /[\s_\-/]/.test(name[position - 1]) ? 1 : 2 + position - next
    next = position + letter.length
  }
  return cost
}

// If nothing matches, tolerate a mistyped or transposed letter in a longer word.
// Keep numbers exact so a search for one numbered skill won't return its neighbors.
function nearWord(name: string, query: string) {
  if (query.length < 4 || /\d/.test(query)) return false
  return name.split(/\s+/).some(word => {
    let i = 0
    while (i < query.length && word[i] === query[i]) i++
    const tail = query.slice(i + 1)
    return word.startsWith(tail, i) || word.startsWith(tail, i + 1) ||
      (word[i] === query[i + 1] && word[i + 1] === query[i] && word.startsWith(query.slice(i + 2), i + 2))
  })
}

export function searchSkills(items: ChatSkill[], value: string, recent: readonly string[] = []) {
  const query = fold(value)
  const ranked = items.map(skill => {
    const name = fold(skill.name)
    const index = recent.indexOf(skill.id)
    return {skill, name, cost:matchCost(name, query), recency:index < 0 ? recent.length : index}
  })
  const matches = ranked.filter(row => Number.isFinite(row.cost))
  const results = matches.length ? matches : ranked.filter(row => nearWord(row.name, query))
  return results.sort((a, b) => a.cost === b.cost
    ? a.recency - b.recency || a.name.localeCompare(b.name)
    : a.cost - b.cost)
    .map(row => row.skill)
}
