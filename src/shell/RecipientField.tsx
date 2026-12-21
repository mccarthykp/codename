import { isComposingKey } from '../design/keyboard'
import { useId, useRef, useState } from 'react'
import { fold } from '../core/search'
import { PeopleMenu, type Person } from './MessageFilter'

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
    {open && <PeopleMenu anchor={anchor} listId={id + '-list'} label="Recipient suggestions" options={matches} query={query.trim()}
      active={active} highlight={highlight} choose={choose}/>}
  </div>
}
