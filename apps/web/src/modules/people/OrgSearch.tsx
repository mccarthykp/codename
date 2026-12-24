import { memo, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { User } from '../../core'
import { fold, fuzzySearch } from '../../core/search'
import { SearchField } from '../../design'
import { compareNames } from '../../shell/compareNames'
import { AvatarContent } from '../../shell/UserAvatar'

export const Person = memo(function Person({member}: {member: User}) {
  return <>
    <span className={'avatar avatar-' + member.role} aria-hidden="true"><AvatarContent user={member}/></span>
    <span className="org-details">
      <strong>{member.name}</strong>
      <small>{member.title}</small>
    </span>
  </>
})

export function OrgSearch({members, editable, onChoose}: {
  members: User[]
  editable: boolean
  onChoose: (userId: string) => void
}) {
  const label = editable ? 'Search workspace users' : 'Find on chart'
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const options = useMemo(() => [...members].sort(compareNames).map(member =>
    ({member, terms: [fold(member.name), fold(member.title)]})), [members])
  const results = useMemo(() => fuzzySearch(options, fold(query)), [options, query])
  const active = index < results.length ? index : 0

  useLayoutEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({block: 'nearest'})
  }, [active, open])

  function choose(userId: string) {
    onChoose(userId)
    setQuery('')
    setOpen(false)
    setIndex(0)
  }

  return <div className="org-search">
    <SearchField role="combobox" aria-label={label} placeholder={label}
      enterKeyHint="search" autoComplete="off" spellCheck={false} value={query} aria-expanded={open} aria-autocomplete="list"
      aria-controls={open ? id : undefined}
      aria-activedescendant={open && results.length ? id + '-' + active : undefined}
      onValueChange={value => { setQuery(value); setIndex(0); setOpen(true) }}
      onFocus={() => { if (query) setOpen(true) }} onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          setOpen(false)
          setQuery('')
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          const count = results.length
          setIndex(count && open ? (active + (event.key === 'ArrowDown' ? 1 : -1) + count) % count : 0)
          setOpen(true)
        } else if (open && results.length && (event.key === 'Enter' ||
            (event.key === 'Tab' && !event.shiftKey && fold(query)))) {
          event.preventDefault()
          choose(results[active].member.id)
        }
      }}/>
    {open && <div className="org-results menu-panel" id={id} role="listbox" aria-label="Workspace users" ref={list}>
      {results.map(({member}, i) =>
        <div className="menu-row flex" role="option" id={id + '-' + i} key={member.id} aria-selected={i === active}
          onPointerMove={() => setIndex(i)} onMouseDown={event => event.preventDefault()} onClick={() => choose(member.id)}>
          <Person member={member}/>
        </div>)}
      {!results.length && <div className="menu-row flex text-muted" role="option" aria-disabled="true" aria-selected="false">
        {members.length ? 'No matching users.' : 'Everyone is already added.'}
      </div>}
    </div>}
  </div>
}
