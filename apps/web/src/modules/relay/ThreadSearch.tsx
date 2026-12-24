import { isComposingKey } from '../../design/keyboard'
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { messageText, type Message } from '../../core'
import type { Reading } from './relayReading'
import { IconButton, SearchField } from '../../design/controls'
import './threadSearch.css'

type Match = {start:number; end:number}
type Hit = Match & {id:string; parent?:string}
export type ThreadMatches = {hits:Match[]; active?:Match}

const literal = (query:string) => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')

function offsets(hit:RegExpExecArray):Match {
  return {start:hit.index, end:hit.index + hit[0].length}
}

// Keep offsets in the original text so case folding never changes what is
// rendered. A literal query may contain punctuation, emoji or regex syntax.
function findMatches(entries:Message[], query:string) {
  const matches = new Map<string,ThreadMatches>()
  const hits:Hit[] = []
  if (!query) return {matches,hits}
  const pattern = literal(query)
  for (const entry of entries) {
    if (entry.kind === 'chat' && entry.deleted) continue
    const parent = entry.kind === 'chat' ? entry.replyTo : undefined
    const ranges:Hit[] = []
    for (const match of messageText(entry).matchAll(pattern)) {
      const hit = {...offsets(match),id:entry.id,parent}
      hits.push(hit)
      ranges.push(hit)
    }
    if (ranges.length) matches.set(entry.id, {hits:ranges})
  }
  return {matches,hits}
}

// Older browsers can still navigate results using inline marks.
function markedText(text:string, matches:ThreadMatches) {
  const parts:ReactNode[] = []
  let offset = 0
  for (const hit of matches.hits) {
    parts.push(text.slice(offset,hit.start),
      <mark key={hit.start} data-active={hit === matches.active}>{text.slice(hit.start,hit.end)}</mark>)
    offset = hit.end
  }
  parts.push(text.slice(offset))
  return parts
}

// Paint over a single text node. Splitting a word into inline elements can
// change kerning, ligatures and line breaks as the query gets longer.
const nativeHighlights = typeof Highlight !== 'undefined' && !!CSS.highlights

function currentMatch(log:HTMLElement) {
  if (!nativeHighlights) return log.querySelector<HTMLElement>('mark[data-active=true]')
  const range = CSS.highlights.get('relay-current')?.values().next().value
  return range instanceof Range && log.contains(range.startContainer) ? range : undefined
}

// Split a match across the existing prose and skill pill without adding
// inline boxes. Every fragment of the active result gets the same color.
function segment(matches:ThreadMatches, offset:number, length:number):ThreadMatches {
  const result:ThreadMatches = {hits:[]}
  for (const hit of matches.hits) {
    const start = Math.max(0,hit.start - offset)
    const end = Math.min(length,hit.end - offset)
    if (start >= end) continue
    const part = {start,end}
    result.hits.push(part)
    if (hit === matches.active) result.active = part
  }
  return result
}

export function SearchText({text, matches, query, offset, as:Tag = 'span'}: {
  text:string; matches?:ThreadMatches; query?:string; offset?:number; as?:'span'|'small'
}) {
  const label = useRef<HTMLElement>(null)
  const ranges = useMemo(() => {
    if (query) return {hits:Array.from(text.matchAll(literal(query)),offsets)}
    return matches && offset !== undefined ? segment(matches,offset,text.length) : matches
  }, [text,query,matches,offset])
  useLayoutEffect(() => {
    if (!nativeHighlights || !ranges?.hits.length) return
    const node = label.current!.firstChild!
    const painted = ranges.hits.map(hit => {
      const name = hit === ranges.active ? 'relay-current' : 'relay-match'
      let group = CSS.highlights.get(name)
      if (!group) {
        group = new Highlight()
        CSS.highlights.set(name,group)
      }
      const range = new Range()
      range.setStart(node,hit.start)
      range.setEnd(node,hit.end)
      group.add(range)
      return {name,group,range}
    })
    return () => {
      for (const {name,group,range} of painted) {
        group.delete(range)
        if (!group.size) CSS.highlights.delete(name)
      }
    }
  }, [text,ranges])
  return <Tag ref={label}>{!nativeHighlights && ranges ? markedText(text,ranges) : text}</Tag>
}

export function useThreadSearch(entries:Message[], log:RefObject<HTMLDivElement>, reading:Reading) {
  const trigger = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const [search,setSearch] = useState<Reading['search']>()
  const selected = search?.selected
  const open = !!search
  const term = search?.query.trim() ?? ''
  const {matches,hits} = useMemo(() => findMatches(entries,term), [entries,term])
  // Start at the newest match. Anchor an explicit choice by message and
  // offset across receipts, new messages and edits earlier in the log.
  const previous = selected ? hits.findIndex(hit => hit.id === selected.id &&
    hit.start === selected.start) : -1
  const index = previous >= 0 ? previous : hits.length - 1
  const active = open ? hits[index] : undefined
  const visible = useMemo(() => {
    if (!active) return matches
    const result = new Map(matches)
    result.set(active.id, {...matches.get(active.id)!,active})
    return result
  }, [matches,active])

  const close = useCallback(() => setSearch(undefined), [])
  function dismiss() {
    returnFocus.current = true
    close()
  }
  function move(delta:number) {
    if (search && hits.length) setSearch({query:search.query,selected:hits[(index + delta + hits.length) % hits.length]})
  }

  useLayoutEffect(() => {
    if (!open && returnFocus.current) {
      returnFocus.current = false
      trigger.current?.focus({preventScroll:true})
    }
  }, [open])
  useLayoutEffect(() => {
    if (!search) return
    // Only typing or stepping through hits requests a jump. Reopening the
    // same search or a new delivery must leave the reader where they scrolled.
    if (reading.search === search) return
    reading.search = search
    if (!active) return
    const node = log.current!
    const mark = currentMatch(node)
    if (!mark) return
    // Typing should not nudge a result that's already visible. Explicit
    // navigation still centers the chosen hit, including after a resize.
    let centered = node.scrollTop
    const reveal = () => {
      if (Math.abs(node.scrollTop - centered) > 1) return
      const viewport = node.getBoundingClientRect()
      const hit = mark.getBoundingClientRect()
      const pinned = node.querySelector<HTMLElement>('.thread-day')?.offsetHeight ?? 0
      if (!selected && hit.top >= viewport.top + pinned && hit.bottom <= viewport.bottom) return
      node.scrollTop += hit.top - viewport.top - pinned - Math.max(0,(viewport.height - pinned - hit.height) / 2)
      centered = node.scrollTop
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    return () => observer.disconnect()
  }, [log,active,search,reading,selected])

  const controls = open ? <form className="thread-search" role="search" aria-label="Search thread"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}
    onSubmit={event => { event.preventDefault(); move(1) }}
    onKeyDown={event => {
      if (isComposingKey(event.nativeEvent)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        dismiss()
      } else if (event.target instanceof HTMLInputElement &&
        (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter')) {
        event.preventDefault()
        move(event.key === 'ArrowUp' || event.key === 'Enter' && event.shiftKey ? -1 : 1)
      }
    }}>
    <SearchField autoFocus autoComplete="off" spellCheck={false} aria-label="Search thread" placeholder="Search"
      enterKeyHint="search" value={search.query} onValueChange={value => setSearch({query:value})}/>
    <output aria-live="polite" aria-atomic="true">{term && (active ? (index + 1) + '/' + hits.length : 'No matches')}</output>
    <IconButton icon={ChevronUp} label="Previous match" disabled={hits.length < 2}
      onMouseDown={event => event.preventDefault()} onClick={() => move(-1)}/>
    <IconButton icon={ChevronDown} label="Next match" disabled={hits.length < 2}
      onMouseDown={event => event.preventDefault()} onClick={() => move(1)}/>
    <IconButton icon={X} label="Close search" onMouseDown={event => event.preventDefault()} onClick={dismiss}/>
  </form> : <IconButton icon={Search} label="Search thread" data-tooltip="left" ref={trigger} aria-expanded={false} onClick={() => setSearch(reading.search ?? {query:''})}/>

  return {controls,open,close,matches:visible,branch:active?.parent}
}
