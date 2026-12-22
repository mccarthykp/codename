import { isComposingKey } from '../design/keyboard'
import { type RefObject, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { User } from '../core'
import { fold } from '../core/search'
import { followPopupAnchor } from './popupAnchor'
import { highlightQuery } from './ThreadSearch'
import { UserAvatar } from './UserAvatar'

export type Person = User & {terms:string[]}

type Props = {
  options:Person[]
  query:string
  search:(query:string) => void
  choose:(id:string) => void
}

export function RecipientField({options, query, search, choose}:Props) {
  const anchor = useRef<HTMLDivElement>(null)
  const id = useId()
  const [open, show] = useState(false)
  const [index, highlight] = useState(-1)
  const term = fold(query.trim())
  const matches = term ? options.filter(person => person.terms.some(text => text.includes(term))) : options
  const active = index < matches.length ? index : -1

  return <div className="recipient-row" ref={anchor}>
    <label htmlFor={id}>To</label>
    <input id={id} role="combobox" aria-label="To" aria-autocomplete="list" aria-expanded={open}
      aria-controls={open ? id + '-list' : undefined}
      aria-activedescendant={open && active >= 0 ? id + '-list-' + active : undefined}
      type="text" autoComplete="off" autoCorrect="off" autoCapitalize="none"
      spellCheck={false} value={query} placeholder="Find a workspace member"
      onChange={event => {
        search(event.target.value)
        highlight(-1)
        show(true)
      }}
      onFocus={() => show(true)} onBlur={() => show(false)}
      onKeyDown={event => {
        if (isComposingKey(event.nativeEvent)) return
        const down = event.key === 'ArrowDown'
        if (down || event.key === 'ArrowUp') {
          event.preventDefault()
          show(true)
          if (matches.length) highlight(!open || active < 0 ? (down ? 0 : matches.length - 1)
            : (active + (down ? 1 : -1) + matches.length) % matches.length)
        } else if (event.key === 'Escape' && open) {
          event.stopPropagation()
          event.preventDefault()
          show(false)
          highlight(-1)
        } else if (event.key === 'Enter' || event.key === 'Tab' && open && active >= 0 && !event.shiftKey) {
          event.preventDefault()
          if (open && active >= 0) choose(matches[active].id)
          else if (term && open && matches.length) choose(matches[0].id)
        }
      }}/>
    {open && <RecipientMenu anchor={anchor} listId={id + '-list'} options={matches} query={query.trim()}
      active={active} highlight={highlight} choose={choose}/>}
  </div>
}

function RecipientMenu({anchor, listId, options, query, active, highlight, choose}: {
  anchor:RefObject<HTMLElement>; listId:string; options:Person[]; query:string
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

  return createPortal(<div className="search-menu recipient-menu" ref={menu}
      onMouseDown={event => event.preventDefault()}>
      <div id={listId} className="overlay-scroll" role="listbox" aria-label="Recipient suggestions">
        {options.map((user, i) =>
          <button type="button" role="option" key={user.id} id={listId + '-' + i}
            aria-selected={active === i} data-highlighted={active === i} tabIndex={-1}
            onPointerMove={event => { if (event.pointerType === 'mouse') highlight(i) }} onClick={() => choose(user.id)}>
            <UserAvatar user={user}/>
            <span>{highlightQuery(user.name,query)}{user.email && user.name !== user.email && <small>{highlightQuery(user.email,query)}</small>}</span>
          </button>)}
      </div>
      {!options.length && <p role="status">No matching people</p>}
    </div>, document.body)
}
