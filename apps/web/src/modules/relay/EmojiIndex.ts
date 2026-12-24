import groups from 'virtual:relay-emoji'
import { fold, fuzzySearch } from '../../core/search'

export type Emoji = {aliases:string[]; forms:string[]; terms:string[]}
export type Choice = {label:string; glyph:string}
export type Suggestion = {start:number; end:number; items:Choice[]}

const aliases = new Map<string, Emoji>()
const modifiable = new Map<string, Emoji>()
const all: Emoji[] = []
let longest = 0

export const categories = Object.entries(groups).map(([name, entries]) => ({
  name,
  items: entries.map(([names, description, forms]) => {
    const terms = [...new Set([...names, ...names.map(key => key.replace(/[-_]/g, ' ')), description])]
    const item = {aliases:names, forms, terms}
    all.push(item)
    for (const key of names) aliases.set(key, item)
    if (forms.length > 1) for (const glyph of forms) {
      modifiable.set(glyph, item)
      longest = Math.max(longest, glyph.length)
    }
    return item
  }),
}))

export function search(query: string) {
  const key = fold(query.replace(/:/g, ''))
  return key ? fuzzySearch(all, key) : all
}

export function choice(item: Emoji, tone:number, query = ''): Choice {
  const name = item.aliases.find(alias => alias.startsWith(query)) ?? item.aliases[0]
  return {glyph:item.forms[tone] ?? item.forms[0], label:':' + name + ':'}
}

// A modifier replaces the whole preceding sequence, including any joined glyphs.
// The preceding code can still be literal when auto-conversion is turned off.
function preceding(text:string) {
  const code = /:([a-z0-9_+-]{1,64}):$/i.exec(text)
  if (code) {
    const item = aliases.get(code[1].toLowerCase())
    if (item && item.forms.length > 1) return {item, start:code.index}
  }
  for (let i = Math.max(0, text.length - longest); i < text.length; i++) {
    const item = modifiable.get(text.slice(i))
    if (item) return {item, start:i}
  }
  return undefined
}

export function suggestions(text:string, end:number, tone:number, complete = false): Suggestion | undefined {
  if (!end || complete && text[end - 1] !== ':') return
  const prefix = text.slice(0, complete ? end - 1 : end)
  const match = /:([a-z0-9_+-]{0,64})$/i.exec(prefix)
  if (!match) return
  const query = match[1].toLowerCase()
  const start = match.index
  // Avoid timestamps, URL schemes and other colons in the middle of a word.
  if (start && /[\p{L}\p{N}_]/u.test(prefix[start - 1])) return
  if ('skin-tone-'.startsWith(query) || query.startsWith('skin-tone-')) {
    const base = preceding(prefix.slice(0, start))
    if (base) {
      const items = base.item.forms.slice(1).map((glyph, i) => ({glyph, label:':skin-tone-' + (i + 2) + ':'}))
        .filter(({label}) => complete ? label === ':' + query + ':' : label.startsWith(':' + query))
      if (items.length) return {start:base.start, end, items}
    }
  }
  if (complete) {
    const item = aliases.get(query)
    if (item) return {start, end, items:[choice(item, tone)]}
    return
  }
  const items = search(query).slice(0, 8).map(item => choice(item, tone, query))
  return items.length ? {start, end, items} : undefined
}
