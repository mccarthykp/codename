export function fold(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim()
}

// Rank exact matches, prefixes and contained phrases ahead of skipped letters.
// Prefer compact matches and word initials, e.g. "po" for "Purchase orders".
export function matchCost(name: string, query: string) {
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
// Keep numbers exact so a search for one numbered entry won't return its neighbors.
export function nearWord(name: string, query: string) {
  if (query.length < 4 || /\d/.test(query)) return false
  return name.split(/\s+/).some(word => {
    let i = 0
    while (i < query.length && word[i] === query[i]) i++
    const tail = query.slice(i + 1)
    return word.startsWith(tail, i) || word.startsWith(tail, i + 1) ||
      (word[i] === query[i + 1] && word[i + 1] === query[i] && word.startsWith(query.slice(i + 2), i + 2))
  })
}

// Fold the terms once when indexing a list. Score each field separately so
// a match cannot span two unrelated messages. Keep ties in input order.
export function fuzzySearch<T extends {terms: string[]}>(items: readonly T[], query: string,
  compare?: (a: T, b: T, cost: number) => number) {
  const ranked = items.map(item => {
    let cost = Infinity
    for (const text of item.terms) {
      cost = Math.min(cost, matchCost(text, query))
      if (!cost) break
    }
    return {item, cost}
  })
  const matches = ranked.filter(row => Number.isFinite(row.cost))
  const results = matches.length ? matches : ranked.filter(row => row.item.terms.some(term => nearWord(term, query)))
  return results.sort((a, b) => a.cost - b.cost || compare?.(a.item, b.item, a.cost) || 0).map(row => row.item)
}
