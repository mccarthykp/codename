import { isComposingKey } from '../../design/keyboard'
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Apple, Car, Cat, Flag, Hand, Hash, Lightbulb, Smile, Trophy, type LucideIcon } from 'lucide-react'
import type { Reactions } from '../../core'
import { categories, choice, search } from './EmojiIndex'
export { suggestions } from './EmojiIndex'

const icons: Record<string, LucideIcon> = {
  'Smileys & Emotion':Smile, 'People & Body':Hand, 'Animals & Nature':Cat, 'Food & Drink':Apple,
  'Travel & Places':Car, Activities:Trophy, Objects:Lightbulb, Symbols:Hash, Flags:Flag,
}
const tones = ['Default', 'Light', 'Medium light', 'Medium', 'Medium dark', 'Dark']
const hands = categories.find(category => category.name === 'People & Body')!.items.find(item => item.aliases.includes('wave'))!.forms

// Only paint the visible category and a small scroll buffer. In particular,
// opening the palette should never fetch every subset of Noto at once.
const batch = 72
export function EmojiPicker({choose,tone,changeTone,reaction}: {
  reaction?:{userId:string; reactions?:Reactions}
  choose:(glyph:string) => void; tone:number; changeTone:(i:number) => void
}) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState(0)
  const [limit, setLimit] = useState(batch)
  const [index, setIndex] = useState(0)
  const results = useMemo(() => query ? search(query) : categories[group].items, [group, query])
  const grid = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (window.matchMedia('(min-width:761px) and (pointer:fine)').matches) field.current?.focus({preventScroll:true})
  }, [])
  useLayoutEffect(() => {
    grid.current!.scrollTop = 0
    setIndex(0)
    setLimit(batch)
  }, [results])

  function navigate(event:KeyboardEvent) {
    const target = grid.current!
    const columns = getComputedStyle(target).gridTemplateColumns.split(' ').length
    const distance = {ArrowRight:1, ArrowLeft:-1, ArrowUp:-columns, ArrowDown:columns}[event.key]
    if (!distance) return
    event.preventDefault()
    const next = Math.max(0, Math.min(target.childElementCount - 1, index + distance))
    const cell = target.children[next] as HTMLButtonElement | undefined
    cell?.focus()
  }

  return <>
    <div className="emoji-groups" role="group" aria-label="Categories">
      {categories.map(({name}, i) => {
        const Icon = icons[name] ?? Smile
        return <button key={name} type="button" data-tooltip="right" aria-label={name} aria-pressed={!query && group === i}
          onClick={() => {setGroup(i); setQuery('')}}><Icon size={16} aria-hidden="true"/></button>
      })}
    </div>
    <input ref={field} type="text" aria-label="Search all emoji" placeholder="Search all emoji" autoComplete="off"
      autoCapitalize="none" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)}
      onKeyDown={event => {
        if (isComposingKey(event.nativeEvent) || !results.length) return
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          grid.current?.querySelector('button')?.focus()
        } else if (event.key === 'Enter') {
          event.preventDefault()
          choose(choice(results[0], tone).glyph)
        }
      }}/>
    <div ref={grid} className="emoji-grid overlay-scroll" role="group" aria-label={query ? 'Search results' : categories[group].name}
      onKeyDown={navigate}
      onScroll={event => {
        const node = event.currentTarget
        if (limit < results.length && node.scrollTop + node.clientHeight * 2 >= node.scrollHeight) setLimit(limit + batch)
      }}>
      {results.slice(0, limit).map((item, i) => {
        const {glyph, label} = choice(item, tone)
        const users = reaction?.reactions?.[glyph]
        return <button key={label} type="button" aria-label={label} data-tooltip="right" tabIndex={i === index ? 0 : -1}
          aria-pressed={reaction ? !!users?.includes(reaction.userId) : undefined}
          data-reacted={users?.length ? true : undefined}
          data-tooltip-label={item.forms[tone] && tone ? label + ':skin-tone-' + (tone + 1) + ':' : undefined}
          onFocus={() => setIndex(i)} onClick={() => choose(glyph)}>
          {glyph}
        </button>
      })}
      {!results.length && <p role="status">No matching emoji</p>}
    </div>
    <div className="emoji-tones" role="group" aria-label="Skin tone">
      <small>Skin tone</small>
      {tones.map((name, i) => <button key={name} type="button" aria-label={name + ' skin tone'} aria-pressed={tone === i}
        data-tooltip="right" data-tooltip-label={i ? ':skin-tone-' + (i + 1) + ':' : name}
        onClick={() => changeTone(i)}>{hands[i]}</button>)}
    </div>
  </>
}
