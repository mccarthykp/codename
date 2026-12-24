import { isComposingKey } from '../../design/keyboard'
import { type RefObject, useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from '../../design/controls'
import { createChatGroup } from './relayClient'
import type { User } from '../../core'
import { fold } from '../../core/search'
import { followPopupAnchor } from '../../shell/popupAnchor'
import { SearchText } from './ThreadSearch'
import { UserAvatar } from '../../shell/UserAvatar'

export type Person = User & {terms:string[]}

export function RecipientField({options,userId,open:openConversation}: {
  options:Person[]; userId:string; open:(id:string)=>void
}) {
  const [query,search] = useState('')
  const [selected,setSelected] = useState<Person[]>([])
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [open, show] = useState(false)
  const [index, highlight] = useState(-1)
  const term = fold(query.trim())
  const ids = new Set(selected.map(person => person.id))
  const matches = options.filter(person => !ids.has(person.id) && (!term || person.terms.some(text => text.includes(term))))
  const active = index < matches.length ? index : -1

  const select = useCallback((people:Person[]) => {
    setSelected(people)
    setError('')
    search('')
    highlight(-1)
    input.current?.focus({preventScroll:true})
    show(false)
  }, [])

  // Soft keyboards can send only beforeinput. WebKit can send only keydown
  // in an empty input. Cancel the key's default edit so it cannot remove two.
  useLayoutEffect(() => {
    if (busy || !selected.length) return
    const field = input.current!
    const removeLast = (event:InputEvent) => {
      if (event.inputType !== 'deleteContentBackward' || event.isComposing || field.value) return
      event.preventDefault()
      select(selected.slice(0,-1))
    }
    field.addEventListener('beforeinput',removeLast)
    return () => field.removeEventListener('beforeinput',removeLast)
  }, [busy,selected,select])

  function choose(personId:string) {
    const person = matches.find(option => option.id === personId)
    if (person) select([...selected,person])
  }

  async function start() {
    if (busy || !selected.length || term) return
    if (selected.some(person => !options.some(option => option.id === person.id))) {
      setError('Remove anyone who is no longer in the workspace.')
      return
    }
    if (selected.length === 1) return openConversation(selected[0].id)
    setBusy(true)
    setError('')
    try {
      const group = await createChatGroup(userId,[...ids])
      if (input.current) openConversation(group)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the group.')
    } finally { setBusy(false) }
  }
  return <form className="chat-recipient overlay-scroll" onSubmit={event => { event.preventDefault(); void start() }}>
    <div className="recipient-row">
      {selected.map(person => <Button key={person.id} scale="small" variant="secondary" pill
        aria-label={'Remove ' + person.name} disabled={busy} onClick={() => select(selected.filter(item => item.id !== person.id))}>
        <span>{person.name}</span><X aria-hidden="true"/>
      </Button>)}
      <input ref={input} disabled={busy} role="combobox" aria-label="To" aria-autocomplete="list" aria-expanded={open}
        aria-controls={open ? id + '-list' : undefined}
        aria-activedescendant={open && active >= 0 ? id + '-list-' + active : undefined}
        type="text" autoComplete="off" autoCorrect="off" autoCapitalize="none"
        spellCheck={false} value={query} placeholder={selected.length ? undefined : 'Find a workspace member'}
        onChange={event => {
          search(event.target.value)
          highlight(-1)
          show(true)
        }}
        onFocus={() => show(true)} onClick={() => show(true)} onBlur={() => show(false)}
        onKeyDown={event => {
          if (isComposingKey(event.nativeEvent)) return
          if (event.key === 'Backspace' && selected.length && !event.currentTarget.value) {
            event.preventDefault()
            if (!event.repeat) select(selected.slice(0,-1))
            return
          }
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
            if (!term && (!open || active < 0)) return
            event.preventDefault()
            if (open && active >= 0) choose(matches[active].id)
            else if (term && open && matches.length) choose(matches[0].id)
          }
        }}/>
    </div>
    {error && <p role="alert">{error}</p>}
    <Button variant="primary" type="submit" busy={busy} disabled={!selected.length || !!term}>
      {selected.length > 1 ? 'Create group' : 'Open chat'}
    </Button>
    {open && <RecipientMenu anchor={input} listId={id + '-list'} options={matches} query={query.trim()}
      active={active} highlight={highlight} choose={choose}/>}
  </form>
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
            <span className="recipient-details">
              <SearchText text={user.name} query={query}/>
              {user.email && user.name !== user.email && <SearchText as="small" text={user.email} query={query}/>}
            </span>
          </button>)}
      </div>
      {!options.length && <p role="status">No matching people</p>}
    </div>, document.body)
}
