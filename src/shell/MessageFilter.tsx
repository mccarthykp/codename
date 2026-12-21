import { type RefObject, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Mail, Search, X } from 'lucide-react'
import type { User } from '../core'
import { fold, fuzzySearch } from '../core/search'
import { followPopupAnchor } from './popupAnchor'
import { highlightQuery } from './ThreadSearch'
import { UserAvatar } from './UserAvatar'

export type Person = {id:string; name:string; user?:User; address?:string; terms:string[]}
type Props = {
  directory: Person[]
  selected: ReadonlySet<string>
  change: (selection: ReadonlySet<string>) => void
  query: string
  search: (text: string) => void
}

export function MessageFilter({directory, selected, change, query, search}: Props) {
  const anchor = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [index, setIndex] = useState(0)
  const [focused, setFocused] = useState(false)
  const [mention, setMention] = useState('')
  const open = focused && !!mention
  const options = useMemo(() => {
    if (!open) return []
    const choices = directory.filter(person => !selected.has(person.id))
    const term = fold(mention.slice(1))
    return term ? fuzzySearch(choices, term) : choices
  }, [directory, selected, open, mention])
  const active = index < options.length ? index : 0
  const people = useMemo(() => {
    const byId = new Map(directory.map(person => [person.id, person]))
    return Array.from(selected, id => byId.get(id)).filter((person): person is Person => !!person)
  }, [directory, selected])

  useLayoutEffect(() => {
    const strip = input.current!.parentElement!
    strip.scrollTo(strip.scrollWidth, strip.scrollHeight)
  }, [people])

  function toggle(id: string) {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    if (directory.every(person => next.has(person.id))) next.clear()
    change(next)
    setMention('')
    setIndex(0)
    input.current?.focus({preventScroll:true})
  }

  function edit(text: string) {
    // Only a leading @ starts a token. Preserve the @ in a full email address.
    const start = text.search(/(?<!\S)@/)
    search(start < 0 ? text : text.slice(0, start))
    setMention(start < 0 ? '' : text.slice(start))
    setIndex(0)
  }

  return <div ref={anchor} className="relay-search" onClick={event => {
    if (anchor.current?.contains(event.target as Node)) input.current?.focus({preventScroll:true})
  }}>
    <Search size={15} aria-hidden="true"/>
    <div className="relay-tokens">
      {people.map(person => <button key={person.id} type="button" className="relay-token"
        aria-label={'Clear filter for ' + person.name} onClick={() => toggle(person.id)}>
        <span>{person.name}</span><X size={12} aria-hidden="true"/>
      </button>)}
      <input ref={input} type="text" role="combobox" autoComplete="off" autoCapitalize="none" spellCheck={false}
        placeholder={people.length ? '' : 'Search or @'} aria-label="Search Relay" aria-autocomplete="list"
        aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-activedescendant={options.length ? listId + '-' + active : undefined}
        value={query + mention} onChange={event => edit(event.target.value)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Backspace' && !query && !mention && people.length && !event.repeat) {
            event.preventDefault()
            toggle(people[people.length - 1].id)
          } else if (event.key === 'Escape' && (query || mention)) {
            event.stopPropagation()
            event.preventDefault()
            if (mention) setMention('')
            else search('')
          } else if (options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
          } else if (options.length && (event.key === 'Enter' || event.key === 'Tab' && !event.shiftKey)) {
            event.preventDefault()
            toggle(options[active].id)
          }
        }}/>
    </div>
    {open && <PeopleMenu anchor={anchor} listId={listId} label="Relay suggestions" options={options} query={mention.slice(1).trim()}
      active={active} highlight={setIndex} choose={toggle}/>}
  </div>
}

export function PeopleMenu({anchor, listId, label, options, query, active, highlight, choose}: {
  anchor:RefObject<HTMLElement>; listId:string; label:string; options:Person[]; query:string
  active:number; highlight:(index:number) => void; choose:(id:string) => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = menu.current!
    return followPopupAnchor(node, anchor.current!, (box, {left, top, width, height, gap}) => {
      const size = Math.min(320, width)
      const below = top + height - box.bottom - gap
      const above = box.top - top - gap
      const up = below < 100 && above > below
      node.style.width = size + 'px'
      node.style.left = Math.max(left, Math.min(box.left, left + width - size)) + 'px'
      node.style.top = (up ? box.top - gap : box.bottom + gap) + 'px'
      node.style.transform = up ? 'translateY(-100%)' : ''
      node.style.setProperty('--menu-room', Math.max(0, up ? above : below) + 'px')
    })
  }, [anchor])

  useLayoutEffect(() => {
    const list = menu.current?.querySelector('[role=listbox]')
    list?.children[active]?.scrollIntoView({block:'nearest'})
  }, [active, options])

  return createPortal(<div className="search-menu message-filter" ref={menu}
      onMouseDown={event => event.preventDefault()}>
      <div id={listId} className="overlay-scroll" role="listbox" aria-label={label}>
        {options.map(({id, user, name, address}, i) =>
          <button type="button" role="option" key={id} id={listId + '-' + i}
            aria-selected={active === i} data-highlighted={active === i} tabIndex={-1}
            onPointerMove={event => { if (event.pointerType === 'mouse') highlight(i) }} onClick={() => choose(id)}>
            {user ? <UserAvatar user={user}/> : <Mail size={16} aria-hidden="true"/>}
            <span>{highlightQuery(name,query)}{address && name !== address && <small>{highlightQuery(address,query)}</small>}</span>
          </button>)}
      </div>
      {!options.length && <p role="status">No matching people</p>}
    </div>, document.body)
}
