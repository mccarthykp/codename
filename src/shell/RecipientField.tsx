import { useId, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { fold } from '../core/search'
import { PeopleMenu, type Person } from './MessageFilter'

// Match workmail's plain mailbox grammar. Each token is one address, never a header.
const atom = /^[a-z0-9!#$%&'*+/=?^_{}|~\x60-]+$/i
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
export function validAddress(address:string) {
  const [local, domain, ...extra] = address.split('@')
  return address.length <= 254 && local.length <= 64 && !extra.length && local.split('.').every(part => atom.test(part))
    && !!domain?.includes('.') && domain.split('.').every(part => label.test(part))
}

type Props = {
  options:Person[]
  query:string
  search:(query:string) => void
} & ({
  chat:true
  choose:(id:string) => void
} | {
  chat?:false
  addresses:string[]
  change:(addresses:string[]) => void
  busy:boolean
})

export function RecipientField(props:Props) {
  const {options, query, search} = props
  const anchor = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [open, show] = useState(false)
  const [index, highlight] = useState(-1)
  const [invalid, setInvalid] = useState(false)
  const addresses = props.chat ? [] : props.addresses
  const term = fold(query.trim())
  const matches = options.filter(person => !addresses.includes(person.id) &&
    (!term || person.terms.some(text => text.includes(term))))
  const active = index < matches.length ? index : -1
  const expanded = open && !!matches.length
  const busy = !props.chat && props.busy

  // Keep the caret reachable when a paste or selection adds several rows.
  useLayoutEffect(() => {
    const field = input.current
    if (field && document.activeElement === field) {
      const values = field.parentElement!
      values.scrollTop = values.scrollHeight
    }
  }, [addresses.length])

  function edit(value:string) {
    search(value)
    highlight(-1)
    setInvalid(false)
    show(true)
  }
  function commit(value:string) {
    if (props.chat) return
    const parts = value.split(/[,;\s]+/).filter(Boolean)
    const valid = parts.filter(validAddress)
    const rest = parts.filter(part => !validAddress(part)).join(', ')
    if (valid.length) props.change([...new Set([...addresses, ...valid.map(address => address.toLowerCase())])])
    search(rest)
    setInvalid(!!rest)
    highlight(-1)
    show(false)
  }
  function choose(key:string) {
    if (props.chat) props.choose(key)
    else {
      input.current?.focus({preventScroll:true})
      commit(key)
    }
  }
  function remove(address:string) {
    if (props.chat) return
    props.change(addresses.filter(item => item !== address))
    input.current?.focus({preventScroll:true})
    show(false)
  }

  return <div className="recipient-row" data-empty={!props.chat && !addresses.length && !query} ref={anchor}>
    <label htmlFor={id}>To{!props.chat && <span aria-hidden="true">:</span>}</label>
    <div className="recipient-values">
      {addresses.map(address => {
        const name = options.find(person => person.id === address)?.name ?? address
        return <span className="relay-token recipient-pill" key={address}>
          <span>{name}</span>
          <button type="button" className="recipient-remove" aria-label={'Remove ' + name}
            aria-description={address} disabled={busy}
            onMouseDown={event => event.preventDefault()} onClick={() => remove(address)}>
            <X size={14} aria-hidden="true"/>
          </button>
        </span>
      })}
      <input id={id} ref={input} role="combobox" aria-label="To" aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={expanded ? id + '-list' : undefined}
        aria-activedescendant={expanded && active >= 0 ? id + '-list-' + active : undefined}
        aria-invalid={invalid} aria-describedby={invalid ? id + '-error' : undefined}
        type="text" inputMode="text" autoComplete="off" autoCorrect="off" autoCapitalize="none"
        spellCheck={false} readOnly={busy} value={query}
        placeholder={props.chat ? 'Find a workspace member' : addresses.length ? '' : 'Recipients'}
        onChange={event => {
          const text = event.target.value
          if (!props.chat && !(event.nativeEvent as InputEvent).isComposing &&
            (/[,;]$/.test(text) || /\s$/.test(text) && validAddress(text.trim()))) commit(text)
          else edit(text)
        }}
        onPaste={event => {
          const text = event.clipboardData.getData('text')
          if (!props.chat && !query && text.split(/[,;\s]+/).filter(Boolean).some(validAddress)) {
            event.preventDefault()
            commit(text)
          }
        }}
        onFocus={() => { if (!busy) show(true) }}
        onBlur={() => { show(false); if (!props.chat && query.trim()) commit(query) }}
        onKeyDown={event => {
          if (busy || event.nativeEvent.isComposing || event.keyCode === 229) return
          const down = event.key === 'ArrowDown'
          if (down || event.key === 'ArrowUp') {
            event.preventDefault()
            show(true)
            if (matches.length) highlight(!expanded || active < 0 ? (down ? 0 : matches.length - 1)
              : (active + (down ? 1 : -1) + matches.length) % matches.length)
          } else if (event.key === 'Escape' && open) {
            event.stopPropagation()
            event.preventDefault()
            show(false)
            highlight(-1)
          } else if (event.key === 'Backspace' && !query && addresses.length && !event.repeat) {
            event.preventDefault()
            remove(addresses[addresses.length - 1])
          } else if (event.key === 'Enter' || event.key === 'Tab' && expanded && active >= 0 && !event.shiftKey) {
            event.preventDefault()
            if (expanded && active >= 0) choose(matches[active].id)
            else if (term && expanded && (props.chat || !query.includes('@'))) choose(matches[0].id)
            else if (!props.chat) commit(query)
          }
        }}/>
      {invalid && <small id={id + '-error'} role="alert">Enter a valid email address.</small>}
    </div>
    {expanded && <PeopleMenu anchor={anchor} listId={id + '-list'} label="Recipient suggestions" options={matches} query={query.trim()}
      active={active} highlight={highlight} choose={choose}/>}
  </div>
}
