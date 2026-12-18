import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Check, SlidersHorizontal } from 'lucide-react'
import { workspaceUsers, type State } from '../core'
import { fold, fuzzySearch } from '../core/search'
import { compareNames } from './compareNames'
import { OverlayPresence, useOverlayFade } from './OverlayPresence'
import { followPopupAnchor } from './popupAnchor'
import { UserAvatar } from './UserAvatar'

type Props = {state: State; value: ReadonlySet<string>; onChange: (ids: ReadonlySet<string>) => void}

export function MessageFilter(props: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return <>
    <button ref={trigger} type="button" className="icon-button" aria-label="Filter messages" data-tooltip="left"
      aria-haspopup="listbox" aria-expanded={open} data-active={props.value.size > 0}
      onMouseDown={event => { if (open) event.preventDefault() }} onClick={() => setOpen(!open)}>
      <SlidersHorizontal aria-hidden="true"/>
    </button>
    <OverlayPresence>{open && <SenderMenu {...props} trigger={trigger} dismiss={() => setOpen(false)}/>}</OverlayPresence>
  </>
}

function SenderMenu({state, value, onChange, trigger, dismiss}: Props & {
  trigger: RefObject<HTMLButtonElement>; dismiss: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const visible = useOverlayFade(menu)
  const listId = useId()
  const [search, setSearch] = useState('')
  const [index, setIndex] = useState(-1)
  const directory = useMemo(() => workspaceUsers(state).sort(compareNames).map(user => ({
    user, id:user.id, terms:[fold(user.name), fold(user.email ?? '')],
  })), [state.users, state.grants])
  const query = fold(search)
  const rows = useMemo(() => query ? fuzzySearch(directory, query) : [{id:'all', user:null}, ...directory],
    [directory, query])
  const active = index < rows.length ? index : -1

  useLayoutEffect(() => {
    if (!visible) return
    const node = menu.current!
    const button = trigger.current!
    setSearch('')
    setIndex(-1)
    node.querySelector('input')!.focus({preventScroll:true})
    const stop = followPopupAnchor(node, button, (box, {left, top, width, height, gap}) => {
      const size = Math.min(320, width)
      const y = Math.max(top, box.bottom + gap)
      node.style.width = size + 'px'
      node.style.left = Math.max(left, Math.min(box.right - size, left + width - size)) + 'px'
      node.style.top = y + 'px'
      node.style.setProperty('--menu-room', top + height - y + 'px')
    })
    function outside(event: Event) {
      const target = event.target as Node
      if (!node.contains(target) && !button.contains(target)) dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      stop()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [visible, trigger])

  useLayoutEffect(() => {
    const list = menu.current!.querySelector<HTMLElement>('[role=listbox]')!
    if (active >= 0) list.children[active]?.scrollIntoView({block:'nearest'})
    else list.scrollTop = 0
  }, [active, query])

  function toggle(id: string) {
    const next = new Set(value)
    if (id === 'all') next.clear()
    else if (!next.delete(id)) next.add(id)
    onChange(next)
  }

  return createPortal(<div ref={menu} className="search-menu message-filter">
    <input type="search" role="combobox" autoComplete="off" spellCheck={false}
      placeholder="Name or email" aria-label="Name or email" aria-autocomplete="list"
      aria-expanded="true" aria-controls={listId} aria-activedescendant={active < 0 ? undefined : listId + '-' + active}
      value={search} onChange={event => { setSearch(event.target.value); setIndex(-1) }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape' || event.key === 'Tab') {
          if (event.key === 'Escape') event.preventDefault()
          event.stopPropagation()
          dismiss()
          trigger.current?.focus({preventScroll:true})
        } else if (rows.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault()
          setIndex(event.key === 'ArrowDown' ? (active + 1) % rows.length : active <= 0 ? rows.length - 1 : active - 1)
        } else if (event.key === 'Enter' && rows.length) {
          event.preventDefault()
          toggle(rows[Math.max(0, active)].id)
        }
      }}/>
    <div id={listId} className="overlay-scroll" role="listbox" aria-label="Senders" aria-multiselectable="true">
      {rows.map(({id, user}, i) => {
        const selected = user ? value.has(id) : value.size === 0
        return <button key={id} type="button" role="option" id={listId + '-' + i}
          data-highlighted={i === active} aria-selected={selected} tabIndex={-1}
          onMouseDown={event => event.preventDefault()} onClick={() => toggle(id)}>
          {user ? <>
            <UserAvatar user={user}/>
            <span>{user.name}{user.email && user.email !== user.name && <small>{user.email}</small>}</span>
          </> : 'All senders'}
          {selected && <Check size={16} aria-hidden="true"/>}
        </button>
      })}
    </div>
    {!rows.length && <p role="status">No matching people</p>}
  </div>, document.body)
}
