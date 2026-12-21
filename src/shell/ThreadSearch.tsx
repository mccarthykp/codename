import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import type { ThreadEntry } from '../core'
import type { Reading } from './relayReading'
import { IconButton, SearchField } from '../design/controls'
import './threadSearch.css'

type Field = 'message' | 'body'
type Hit = {email:boolean; id:string; field:Field; start:number; end:number; parent?:string}
export type ThreadMatches = {message:Hit[]; body:Hit[]; active?:Hit}

const literal = (query:string) => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')

// Sidebar and suggestion highlights use the same literal matching as the log.
export function highlightQuery(text:string, query:string) {
  if (!query) return text
  const parts:ReactNode[] = []
  let start = 0
  for (const hit of text.matchAll(literal(query))) {
    parts.push(text.slice(start,hit.index),<mark key={hit.index}>{hit[0]}</mark>)
    start = hit.index + hit[0].length
  }
  return start ? [...parts,text.slice(start)] : text
}

// Keep offsets in the original text so case folding never changes what is
// rendered. A literal query may contain punctuation, emoji or regex syntax.
function findMatches(entries:ThreadEntry[], query:string) {
  const matches = new Map<string,ThreadMatches>()
  const hits:Hit[] = []
  if (!query) return {matches,hits}
  const pattern = literal(query)
  for (const entry of entries) {
    if (entry.kind === 'chat' && entry.deleted) continue
    const parent = entry.kind === 'chat' ? entry.replyTo : undefined
    const ranges:ThreadMatches = {message:[], body:[]}
    function scan(text:string, field:Field) {
      for (const match of text.matchAll(pattern)) {
        const hit = {email:entry.kind === 'mail', id:entry.id, parent, field, start:match.index, end:match.index + match[0].length}
        hits.push(hit)
        ranges[field].push(hit)
      }
    }
    scan(entry.message, 'message')
    if (entry.kind === 'mail' && entry.body) scan(entry.body, 'body')
    if (ranges.message.length || ranges.body.length) matches.set(entry.id, ranges)
  }
  return {matches,hits}
}

export function highlighted(text:string, matches?:ThreadMatches, field:Field = 'message') {
  if (!matches?.[field].length) return text
  const parts:ReactNode[] = []
  let offset = 0
  for (const hit of matches[field]) {
    parts.push(text.slice(offset,hit.start),
      <mark key={hit.start} data-active={hit === matches.active}>{text.slice(hit.start,hit.end)}</mark>)
    offset = hit.end
  }
  parts.push(text.slice(offset))
  return parts
}

export function useThreadSearch(entries:ThreadEntry[], log:RefObject<HTMLDivElement>, sidebarQuery:string, reading:Reading, email:boolean, setEmail:(email:boolean) => void) {
  const trigger = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const [search,setSearch] = useState<Reading['search']>()
  const selected = search?.selected
  const open = !!search
  const term = (search?.query ?? sidebarQuery).trim()
  const {matches,hits} = useMemo(() => findMatches(entries,term), [entries,term])
  // Start at the newest match. Anchor an explicit choice by message and
  // offset across receipts, new messages and edits earlier in the log.
  const previous = selected ? hits.findIndex(hit => hit.id === selected.id &&
    hit.field === selected.field && hit.start === selected.start) : -1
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
    if (active && active.email !== email) {
      // Mount the matching history before measuring the highlighted text.
      setEmail(active.email)
      return
    }
    reading.search = search
    if (!active) return
    const node = log.current!
    const mark = node.querySelector<HTMLElement>('mark[data-active=true]')
    if (!mark) return
    // Keep the hit centered through keyboard and pane resizes until
    // the reader moves away from it.
    let centered = node.scrollTop
    const reveal = () => {
      if (Math.abs(node.scrollTop - centered) > 1) return
      const viewport = node.getBoundingClientRect()
      const hit = mark.getBoundingClientRect()
      const pinned = node.querySelector<HTMLElement>('.thread-day')?.offsetHeight ?? 0
      node.scrollTop += hit.top - viewport.top - pinned - Math.max(0,(viewport.height - pinned - hit.height) / 2)
      centered = node.scrollTop
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    return () => observer.disconnect()
  }, [log,active,search,reading,email,setEmail])

  const controls = open ? <form className="thread-search" role="search" aria-label="Search thread"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}
    onSubmit={event => { event.preventDefault(); move(1) }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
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
