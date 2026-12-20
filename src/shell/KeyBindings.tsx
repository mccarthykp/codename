import { Button, IconButton } from '../design/controls'
import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { X } from 'lucide-react'
import { SelectControl } from './SelectControl'
import { emailSendOptions, useEmailShortcut } from './relayPreferences'

const chatKeys = [
  ['Send message', 'Enter'],
  ['New line', 'Shift+Enter'],
  ['Show skills', '/'],
  ['Navigate skills', '↑ or ↓'],
  ['Insert highlighted skill or clear unmatched search', 'Tab'],
  ['Close skills or clear unmatched search', 'Esc'],
] as const

const groups = [
  { title: 'Dashboard', actions: [
    ['notifications', 'Toggle notifications'],
    ['agent', 'Toggle Agent pane'],
    ['sidebar', 'Toggle sidebar'],
    ['preferences', 'Open preferences'],
    ['guide', 'Open demo guide'],
  ] },
  { title: 'View actions', actions: [
    ['search', 'Focus search', 'Material sourcing and Purchase orders'],
    ['preferred', 'Toggle Preferred only', 'Supplier directory and Supplier quotes'],
    ['unread', 'Toggle unread only', 'Notifications'],
    ['sort', 'Sort notifications', 'Notifications'],
    ['filter', 'Filter notifications', 'Notifications'],
  ] },
] as const
type BindingRow = (typeof groups)[number]['actions'][number]
const actions = groups.flatMap<BindingRow>(group => group.actions)
type Action = typeof actions[number][0]
type Bindings = Partial<Record<Action, string>>
const triggers = ['Press', 'Release', 'Hold'] as const
export type Trigger = typeof triggers[number]
type Shortcuts = {bindings: Bindings; modes: Partial<Record<Action, Trigger>>}
const holdMs = 400
export const ShortcutContext = createContext<Bindings>({})
export const useShortcut = (action: Action) => useContext(ShortcutContext)[action]

// Store the aria-keyshortcuts spelling, with familiar modifier names for display.
function formatShortcut(value: string) {
  return value.replace('Control+', 'Ctrl+').replace('Meta+', 'Command+').replaceAll('+', ' + ')
}

export function ShortcutKeys({value, mode}: {value: string; mode?: Trigger}) {
  return <span className="shortcut-keys">{formatShortcut(value).split(' + ').map((key, index) =>
    <Fragment key={index}>
      {index > 0 && <span className="key-separator"> + </span>}
      <kbd><span>{index === 0 && mode ? mode + ' ' : ''}{key}</span></kbd>
    </Fragment>
  )}</span>
}

// Exact combinations only. Keep modified variants available unless they also
// have a known browser or system action.
const reserved: Record<string, string> = {
  Alt: 'A D E F',
  'Alt+Shift': 'A B I N T',
  Control: 'A C D E F G H J K L M N O P Q R S T U V W X Y Z 0 1 2 3 4 5 6 7 8 9',
  'Control+Shift': 'A B C D E G I J K L M N O P Q R S T U V W Y Z',
  Meta: 'A C D F G H L M N O P Q R S T V W X Y Z 0 1 2 3 4 5 6 7 8 9',
  'Meta+Shift': 'A B C D E G H J M N P Q R T U V W Z 3 4 5 6',
  'Alt+Meta': 'D F H I J L M P S U V W',
  'Control+Meta': 'D F Q',
  'Control+Alt+Meta': '8',
}

// Meta is the Windows key on Windows. Don't offer its system shortcuts as Command.
const windows = navigator.platform.startsWith('Win')
const windowsReserved: Record<string, string> = {
  Meta: 'B E I J K U',
  'Meta+Shift': 'F S V W 0 1 2 3 4 5 6 7 8 9',
  'Alt+Meta': 'B D H K R 0 1 2 3 4 5 6 7 8 9',
  'Control+Meta': 'C D N O S V 0 1 2 3 4 5 6 7 8 9',
  'Control+Meta+Shift': 'B 0 1 2 3 4 5 6 7 8 9',
}

const modifiers = ['Control', 'Alt', 'Meta', 'Shift']
const nativeKeys = new Set(['Tab', 'Escape', 'AltGraph', 'Dead', 'Process', 'Unidentified',
  'CapsLock', 'ScrollLock', 'NumLock', 'PrintScreen', 'ContextMenu', 'Pause'])
const reservedKeys: Record<string, string[]> = {
  '': ['F1', 'F3', 'F5', 'F6', 'F7', 'F10', 'F11', 'F12'],
  Alt: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'Space', 'F4'],
  Control: ['F4', 'F5', 'F6', 'F11', 'F12', 'Home', 'End', 'ArrowLeft', 'ArrowRight', '=', 'Plus', '-', '[', ']'],
  'Control+Shift': ['Delete', 'F5', '=', 'Plus', 'F6'],
  'Control+Alt': ['Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  Meta: ['Space', ',', '=', 'Plus', '-', '[', ']', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  'Meta+Shift': ['Space', '=', 'Plus', '[', ']'],
  'Control+Meta': ['Space'],
  Shift: ['F5', 'F10'],
}

// Keep modifier order stable. Ordinary keys form an unordered chord, so N+G
// and G+N cannot be assigned to two different actions.
function allowed(value: string) {
  const parts = value.split('+')
  const mods = modifiers.filter(key => parts.includes(key))
  const keys = parts.slice(mods.length)
  const prefix = mods.join('+')
  if (!keys.length || new Set(parts).size !== parts.length ||
      [...mods, ...keys.sort()].join('+') !== value) return false
  return keys.every(key => !modifiers.includes(key) && !nativeKeys.has(key) &&
    (/^[^\s+]$/u.test(key) || /^[A-Z][a-zA-Z0-9]+$/.test(key)) &&
    !reservedKeys[prefix]?.includes(key) && !reserved[prefix]?.split(' ').includes(key) &&
    !(windows && windowsReserved[prefix]?.split(' ').includes(key)))
}

function ordinaryKey(event: KeyboardEvent) {
  if (event.getModifierState('AltGraph') || event.keyCode === 229) return
  if (event.key === ' ') return 'Space'
  // Keep the same key when Shift turns a digit into punctuation or Option
  // produces an alternate character on macOS.
  if (/^Digit[0-9]$/.test(event.code) && event.shiftKey) return event.code.slice(-1)
  if (event.altKey && /^Key[A-Z]$/.test(event.code) && !/^[a-z]$/i.test(event.key)) return event.code.slice(-1)
  if (nativeKeys.has(event.key)) return
  if (event.key === '+') return 'Plus'
  return event.key.length === 1 ? event.key.toUpperCase() : event.key
}

function chord(event: KeyboardEvent, keys: Iterable<string>) {
  const mods = modifiers.filter(name => event.getModifierState(name))
  return [...mods, ...new Set(Array.from(keys).sort())].join('+')
}

function parse(raw: string | null, userId: string): Shortcuts {
  const defaults: Shortcuts = {bindings: userId === 'admin' ? {notifications: 'Alt+N'} : {}, modes: {}}
  if (!raw) return defaults
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return defaults
    // Existing profiles store plain key strings. Missing modes always mean Press.
    const result: Shortcuts = {bindings: {}, modes: {}}
    for (const [id] of actions) {
      const value = data[id]
      if (typeof value !== 'string' || !allowed(value) || Object.values(result.bindings).includes(value)) continue
      result.bindings[id] = value
      if (triggers.includes(data.modes?.[id])) result.modes[id] = data.modes[id]
    }
    return result
  } catch { return defaults }
}

function subscribe(update: () => void) {
  window.addEventListener('storage', update)
  window.addEventListener('bindings-changed', update)
  return () => {
    window.removeEventListener('storage', update)
    window.removeEventListener('bindings-changed', update)
  }
}

export function useKeyBindings(userId: string, desktop: boolean, agentAccess: boolean) {
  const key = 'codename.bindings.v1.' + userId
  function read() {
    try { return localStorage.getItem(key) } catch { return null }
  }
  const raw = useSyncExternalStore(subscribe, read)
  const shortcuts = useMemo<Shortcuts>(() => desktop ? parse(raw, userId) : {bindings: {}, modes: {}}, [desktop, raw, userId])
  // The dispatcher and tooltips share the same resolved trigger for every chord.
  const assigned = useMemo(() => {
    const byKey = new Map<string, Trigger>()
    for (const [id] of actions) {
      if (id === 'agent' && !agentAccess) continue
      const key = shortcuts.bindings[id]
      if (key) byKey.set(key, shortcuts.modes[id] ?? 'Press')
    }
    return byKey
  }, [shortcuts, agentAccess])
  function save({bindings, modes}: Shortcuts) {
    try {
      localStorage.setItem(key, JSON.stringify({...bindings, modes}))
      window.dispatchEvent(new Event('bindings-changed'))
    } catch { return 'This browser could not save the shortcut.' }
  }
  function assign(id: Action, value?: string) {
    const current = parse(read(), userId)
    if (value) {
      if (!allowed(value)) return formatShortcut(value) + ' is reserved by the system or browser. Try another combination.'
      const conflict = actions.find(([other]) => other !== id && current.bindings[other] === value)
      if (conflict) return formatShortcut(value) + ' is already assigned to ' + conflict[1] + '.'
      current.bindings[id] = value
    } else {
      delete current.bindings[id]
      delete current.modes[id]
    }
    return save(current)
  }
  function setMode(id: Action, mode: Trigger) {
    const current = parse(read(), userId)
    if (!current.bindings[id]) return
    current.modes[id] = mode
    return save(current)
  }
  return {...shortcuts, assigned, assign, setMode, agentAccess}
}

// Only dispatch to a currently rendered control. Its existing handler remains
// responsible for permissions, focus, pane state and animation.
export function useDashboardShortcuts(root: RefObject<HTMLElement>, {bindings, assigned}: ReturnType<typeof useKeyBindings>, openPreferences: () => void, toggleSidebar: () => void) {
  useEffect(() => {
    if (!assigned.size) return
    const combinations = Array.from(assigned.keys(), value => value.split('+'))
    const held = new Map<string, string>()
    let pendingRelease: string | undefined
    let holdTimer: number | undefined
    function cancelPending() {
      window.clearTimeout(holdTimer)
      holdTimer = undefined
      pendingRelease = undefined
    }
    function reset() {
      held.clear()
      cancelPending()
    }
    function blocked(target: EventTarget | null) {
      return document.visibilityState !== 'visible' || !document.hasFocus() || !root.current ||
        document.querySelector('dialog[open], .account-menu, .agent-picker') ||
        (target instanceof HTMLElement && (target.isContentEditable ||
          target.closest('input, textarea, select, [role=textbox], [role=combobox], [role=menu]')))
    }
    function dispatch(value: string, event?: KeyboardEvent) {
      if (!root.current) return
      const action = value === bindings.preferences ? openPreferences : value === bindings.sidebar ? toggleSidebar : null
      const target = root.current.querySelector<HTMLElement>('[aria-keyshortcuts="' + CSS.escape(value) + '"]')
      if (!action && (!target || !target.getClientRects().length || target.closest('[inert], :disabled, [aria-disabled=true]'))) return
      event?.preventDefault()
      // A shortcut is not a Tab stop. Avoid promoting pointer focus to a keyboard ring.
      const focused = document.activeElement
      if (focused instanceof HTMLElement && root.current.contains(focused)) focused.blur()
      if (action) action()
      else if (target instanceof HTMLSelectElement) {
        try { target.showPicker?.() } catch { /* The browser may require fresh user activation. */ }
      } else if (value === bindings.search) {
        target?.focus({preventScroll: true})
      } else target?.click()
    }
    function onKey(event: KeyboardEvent) {
      if (event.repeat) return
      if (event.defaultPrevented || event.isComposing || blocked(event.target)) return reset()
      cancelPending()
      if (modifiers.includes(event.key)) return
      const key = ordinaryKey(event)
      if (!key) return reset()
      if (['Enter', 'Space'].includes(key) && event.target instanceof Element &&
          event.target.closest('button, a[href], [role=button]')) return reset()
      held.set(event.code || event.key, key)
      const value = chord(event, held.values())
      const mode = assigned.get(value)
      // Defer a shorter Press binding when it also starts a longer chord.
      const parts = value.split('+')
      const longer = combinations.some(tokens => tokens.length > parts.length &&
        modifiers.every(mod => tokens.includes(mod) === parts.includes(mod)) &&
        parts.every(part => tokens.includes(part)))
      if (!mode && !longer) return
      if (mode === 'Press' && !longer) return dispatch(value, event)
      event.preventDefault()
      if (mode === 'Hold') {
        holdTimer = window.setTimeout(() => {
          holdTimer = undefined
          if (!blocked(document.activeElement)) dispatch(value)
        }, holdMs)
      } else if (mode) pendingRelease = value
    }
    function onRelease(event: KeyboardEvent) {
      // Releasing any member ends the chord. Command can swallow other keyups on macOS.
      if (event.key === 'Meta') held.clear()
      else if (!modifiers.includes(event.key) && !held.delete(event.code || event.key)) return
      const value = pendingRelease
      cancelPending()
      if (value && !event.defaultPrevented && !event.isComposing && !blocked(event.target)) dispatch(value, event)
    }
    const events = new AbortController()
    const options = {signal: events.signal}
    window.addEventListener('keydown', onKey, options)
    window.addEventListener('keyup', onRelease, options)
    window.addEventListener('blur', reset, options)
    window.addEventListener('pointerdown', reset, options)
    window.addEventListener('hashchange', reset, options)
    document.addEventListener('visibilitychange', reset, options)
    return () => {
      reset()
      events.abort()
    }
  }, [root, bindings, assigned, openPreferences, toggleSidebar])
}

export function KeyBindings({userId, bindings, modes, assign, setMode, agentAccess}: ReturnType<typeof useKeyBindings> & {userId:string}) {
  const [emailKey, setEmailKey] = useEmailShortcut(userId)
  const [recording, record] = useState<Action | null>(null)
  const pressed = useRef(new Set<string>())
  const [preview, setPreview] = useState('')
  function clearKeys() {
    pressed.current.clear()
    setPreview('')
  }
  const [warning, warn] = useState('')
  const [status, announce] = useState('')
  function finish(id: Action, value?: string) {
    clearKeys()
    const error = assign(id, value)
    warn(error ?? '')
    if (!error) {
      record(null)
      announce(value ? 'Shortcut saved. ' + formatShortcut(value) : 'Shortcut cleared.')
    }
  }

  return <div className="key-bindings">
    <span className="sr-only" role="status">{status}</span>
    <p id="shortcut-help">Create your own keyboard shortcuts. Your system or browser may intercept reserved shortcuts.</p>
    {groups.map(group => <section className="ui-settings-group" key={group.title}>
      <h3>{group.title}</h3>
      <div className="settings-card">
        {group.actions.map(([id, label, scope]) => {
          const unavailable = id === 'agent' && !agentAccess
          const active = !unavailable && recording === id
          const value = bindings[id]
          const shown = active ? preview : value
          return <div className="setting-toggle-row" key={id}>
            <div><strong>{label}</strong>{scope && <small>{scope}</small>}
              {unavailable && <small>Requires access to an Agent model.</small>}
              {active && warning && <small role="alert">{warning}</small>}
            </div>
            <div className="binding-controls">
              <Button type="button" variant="outline" aria-pressed={active} disabled={unavailable}
                aria-label={label + (value ? ', ' + formatShortcut(value) : ', set shortcut')}
                aria-describedby="shortcut-help"
                onClick={event => {
                  // Safari may leave focus on the previous control after a mouse click.
                  event.currentTarget.focus({preventScroll: true})
                  clearKeys()
                  warn('')
                  announce(active ? '' : 'Press a shortcut for ' + label)
                  record(active ? null : id)
                }}
                onBlur={() => { clearKeys(); record(null); warn('') }}
                onKeyDown={event => {
                  if (!active || event.nativeEvent.isComposing) return
                  if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) return
                  if (modifiers.includes(event.key) || event.key === 'AltGraph') return
                  event.preventDefault()
                  if (event.repeat) return
                  if (event.key === 'Escape') { clearKeys(); warn(''); record(null); return }
                  const key = ordinaryKey(event.nativeEvent)
                  if (!key) {
                    clearKeys()
                    return warn('Reserved or unsupported key. Try another shortcut.')
                  }
                  warn('')
                  pressed.current.add(key)
                  setPreview(chord(event.nativeEvent, pressed.current))
                }}
                onKeyUp={event => {
                  if (!active || !preview || (event.key !== 'Meta' && modifiers.includes(event.key))) return
                  event.preventDefault()
                  finish(id, preview)
                }}>
                {shown ? <ShortcutKeys value={shown}/> : active ? 'Press keys...' : 'Set shortcut'}
              </Button>
              {value && <SelectControl disabled={unavailable} aria-label={'Trigger for ' + label} value={modes[id] ?? 'Press'}
                onChange={event => {
                  const mode = event.currentTarget.value as Trigger
                  const error = setMode(id, mode)
                  warn(error ?? '')
                  if (!error) announce(label + ' triggers on ' + mode + '.')
                }}>
                {triggers.map(mode => <option key={mode}>{mode}</option>)}
              </SelectControl>}
              {value && <IconButton icon={X} label={'Clear shortcut for ' + label}
                onClick={event => {
                  event.currentTarget.parentElement?.querySelector('button')?.focus()
                  finish(id)
                }}/>}
            </div>
          </div>
        })}
      </div>
    </section>)}
    <section className="ui-settings-group chat-bindings">
      <h3>Agent chat</h3>
      <div className="settings-card">
        {chatKeys.map(([label, key]) => <div className="setting-toggle-row" key={label}>
          <div><strong>{label}</strong>{key === 'Enter' && <small>Include /Skillio in each demo message.</small>}</div>
          <div className="binding-controls">
            {key === '↑ or ↓' ? <><ShortcutKeys value="↑"/> or <ShortcutKeys value="↓"/></> : <ShortcutKeys value={key}/>}
          </div>
        </div>)}
      </div>
    </section>
    <section className="ui-settings-group">
      <h3>Relay email</h3>
      <div className="settings-card">
        <div className="setting-toggle-row">
          <div><strong>Send email</strong>
            <small>{emailKey === 'Enter' ? 'Shift + Enter starts a new line.' : 'Enter starts a new line.'}</small>
          </div>
          <div className="binding-controls">
            <SelectControl aria-label="Send email shortcut" value={emailKey} onChange={event => {
              const next = event.currentTarget.value as keyof typeof emailSendOptions
              setEmailKey(next)
              announce('Send email. ' + emailSendOptions[next])
            }}>
              {Object.entries(emailSendOptions).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
            </SelectControl>
          </div>
        </div>
      </div>
    </section>
    {!recording && warning && <p role="alert">{warning}</p>}
  </div>
}
