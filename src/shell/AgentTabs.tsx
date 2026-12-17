import { ChevronDown, Plus, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { agentPermissions, modelProviders, permissionSource, type AgentChat, type State } from '../core'
import { permissionCopy } from '../management/Permissions'
import { OverlayPresence, useOverlayFade } from './OverlayPresence'

// The draft is always present. Only saved chat IDs need to be tracked per user.
type Session = { ids: string[]; active: string | null }

export function useAgentTabs(userId: string, chats: AgentChat[] = []) {
  const [sessions, setSessions] = useState(() => new Map<string, Session>())
  const history = chats.filter(chat => chat.userId === userId)
  const saved = new Map(history.map(chat => [chat.id, chat]))
  const session = sessions.get(userId)
  const tabs = (session?.ids ?? []).flatMap(id => saved.get(id) ?? [])
  const ids = tabs.map(chat => chat.id)
  const current = session?.active == null ? undefined : saved.get(session.active)
  const active = current?.id ?? null

  function update(ids: string[], active: string | null) {
    setSessions(previous => new Map(previous).set(userId, {ids, active}))
  }

  function select(id: string | null) {
    update(id === null || ids.includes(id) ? ids : [...ids, id], id)
  }

  function close(id: string) {
    const remaining = ids.filter(tab => tab !== id)
    const neighbor = remaining[ids.indexOf(id)] ?? remaining.at(-1) ?? null
    update(remaining, active === id ? neighbor : active)
  }

  return {tabs, active, current, history, select, close}
}

type Chats = ReturnType<typeof useAgentTabs>

export function AgentToolbar({chats}: {chats: Chats}) {
  const {tabs, active} = chats
  const [open, setOpen] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)

  useLayoutEffect(() => {
    if (active === null) return
    const button = selected.current!
    const reveal = () => button.parentElement?.scrollIntoView({block:'nearest', inline:'nearest'})
    reveal()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(reveal) : null
    observer?.observe(strip.current!)
    return () => observer?.disconnect()
  }, [active, tabs.length])

  useLayoutEffect(() => {
    if (!open) return
    const menu = document.getElementById('chat-history')!
    const target = menu.querySelector<HTMLButtonElement>('[aria-checked=true]') ?? menu.querySelector('button') ?? menu
    target.focus()
  }, [open])

  useLayoutEffect(() => {
    if (restore.current) selected.current?.focus({preventScroll:true})
    restore.current = false
  })

  function select(id: string | null = null) {
    restore.current = true
    setOpen(false)
    chats.select(id)
  }

  function close(id: string) {
    setOpen(false)
    chats.close(id)
    restore.current = true
  }

  function keys(event: KeyboardEvent, id: string | null) {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    const order = [null, ...tabs.map(tab => tab.id)]
    const index = order.indexOf(id)
    switch (event.key) {
      case 'ArrowLeft': select(order[(index + order.length - 1) % order.length]); break
      case 'ArrowRight': select(order[(index + 1) % order.length]); break
      case 'ArrowDown': setOpen(true); break
      case 'Delete': if (id !== null) close(id); break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  return <div className="chat-tabs" role="group" aria-label="Open chats">
    <div className="chat-tab chat-new" data-active={active === null}>
      <button className="chat-title" ref={active === null ? selected : undefined} type="button"
        aria-pressed={active === null} aria-controls="main-content"
        onKeyDown={event => keys(event, null)}
        onClick={() => active === null ? setOpen(!open) : select()}>
        <span>New chat</span>
      </button>
      <button className="chat-history-trigger" ref={trigger} type="button" aria-label="Chat history"
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? 'chat-history' : undefined}
        onKeyDown={event => keys(event, null)} onClick={() => setOpen(!open)}>
        <ChevronDown size={14} aria-hidden="true"/>
      </button>
    </div>
    {tabs.length > 0 && <div className="chat-saved" ref={strip}
      onWheel={event => {
        if (event.ctrlKey || event.deltaX || event.shiftKey) return
        const row = event.currentTarget
        if (row.scrollWidth > row.clientWidth) row.scrollLeft += event.deltaY
      }}>
      {tabs.map(({id, title}) => <div className="chat-tab" key={id} data-active={active === id}>
        <button className="chat-title" ref={active === id ? selected : undefined} type="button"
          aria-pressed={active === id} aria-controls="main-content"
          onKeyDown={event => keys(event, id)} onClick={() => select(id)}>
          <span>{title}</span>
        </button>
        <button type="button" className="chat-close" aria-label={'Close ' + title}
          onClick={() => close(id)}><X size={14} aria-hidden="true"/></button>
      </div>)}
    </div>}
    <OverlayPresence>
      {open && <HistoryMenu chats={chats} trigger={trigger} select={select} dismiss={() => setOpen(false)}/>}
    </OverlayPresence>
  </div>
}

function HistoryMenu({chats, trigger, select, dismiss}: {
  chats: Chats
  trigger: RefObject<HTMLButtonElement>
  select: (id?: string) => void
  dismiss: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  useOverlayFade(menu)

  useLayoutEffect(() => {
    const panel = menu.current!
    const anchor = trigger.current!.parentElement!
    function position() {
      const rect = anchor.getBoundingClientRect()
      const gap = parseFloat(getComputedStyle(panel).getPropertyValue('--menu-padding'))
      const edge = parseFloat(getComputedStyle(panel).getPropertyValue('--menu-edge-space'))
      panel.style.left = Math.max(edge, Math.min(rect.left, window.innerWidth - panel.offsetWidth - edge)) + 'px'
      panel.style.setProperty('--history-top', rect.bottom + gap + 'px')
    }
    position()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [trigger])

  useEffect(() => {
    function outside(event: Event) {
      const target = event.target as Node
      if (target instanceof Element && target.closest('.notification-card') && !target.closest('.notification-action')) return
      if (!menu.current?.contains(target) && !trigger.current?.parentElement?.contains(target)) dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [trigger, dismiss])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.stopPropagation()
      dismiss()
      trigger.current?.focus({preventScroll:true})
      return
    }
    const items = Array.from(event.currentTarget.querySelectorAll('button'))
    if (!items.length) return
    const index = items.indexOf(event.target as HTMLButtonElement)
    const last = items.length - 1
    let next: number
    switch (event.key) {
      case 'Home': next = 0; break
      case 'End': next = last; break
      case 'ArrowDown': next = (index + 1) % items.length; break
      case 'ArrowUp': next = (index + last) % items.length; break
      default: return
    }
    event.preventDefault()
    items[next].focus()
  }

  return createPortal(<div id="chat-history" className="chat-history overlay-scroll" ref={menu} role="menu"
    aria-label="Chat history" tabIndex={-1} onKeyDown={navigate}>
    {chats.current && <>
      <button role="menuitem" tabIndex={-1} type="button" onClick={() => select()}>
        <Plus size={14} aria-hidden="true"/>New chat
      </button>
      <hr/>
    </>}
    {!chats.history.length && <p>No chat history</p>}
    {chats.history.map(chat => <button type="button" key={chat.id} role="menuitemradio"
      aria-checked={chat.id === chats.active} tabIndex={-1} onClick={() => select(chat.id)}>
      <span>{chat.title}</span>
      {chat.id === chats.active && <span className="checkmark" aria-hidden="true"/>}
    </button>)}
  </div>, document.body)
}

// The full page and the desktop pane resolve the same effective grants.
export function AgentModels({state, userId, pane}: {state: State; userId: string; pane?: boolean}) {
  return <div className="agent-models">
    {agentPermissions.map(permission => {
      const source = permissionSource(state, userId, permission)
      if (!source) return null
      const [name, description] = permissionCopy[permission]
      const config = state.workspaceModel
      return <div key={permission}>
        <strong>{name}</strong>
        {pane && source === 'delegated' && <small className="text-accent">Delegated access</small>}
        <small>{permission === 'codenameModel' ? description : config
          ? modelProviders[config.provider] + ' · ' + config.model
          : 'No workspace provider configured.'}</small>
      </div>
    })}
    <p>Agent is not available in this demo.</p>
  </div>
}

export function AgentConversation({chat}: {chat: AgentChat}) {
  return <section className="chat-conversation" aria-label={chat.title}>
    {chat.messages.map((message, index) => <article key={index}>
      <strong>{message.role === 'user' ? 'You' : 'Agent'}</strong>
      <p>{message.text}</p>
    </article>)}
  </section>
}
