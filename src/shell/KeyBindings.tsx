import { Button, IconButton } from '../design/controls'
import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { X } from 'lucide-react'
import { SelectControl } from './SelectControl'
import { actions, allowed, ariaShortcut, groups, nativeKeys, parseShortcuts, serializeShortcuts,
  shortcutKeycaps, shortcutLabel, triggers, type Action, type Bindings, type EmailShortcut, type Trigger } from '../core/shortcuts'
import { useShortcutStorage } from './shortcutStorage'
export type { Trigger } from '../core/shortcuts'

const chatKeys = [
  ['Send message', 'Enter'],
  ['New line', 'Shift+Enter'],
  ['Show skills', '/'],
  ['Navigate skills', '↑ or ↓'],
  ['Insert highlighted skill or clear unmatched search', 'Tab'],
  ['Close skills or clear unmatched search', 'Esc'],
] as const

const holdMs = 400
export const ShortcutContext = createContext<Bindings & {email?:string}>({})
export const useShortcut = (action: Action | 'email') => useContext(ShortcutContext)[action]

const apple = navigator.platform
  ? /^(Mac|iPhone|iPad|iPod|iOS)/i.test(navigator.platform)
  : /Macintosh|Mac OS X|iPhone|iPad|iPod/i.test(navigator.userAgent)
const modifiers = ['Control', 'Alt', 'Meta', 'Shift']
const formatShortcut = (value: string) => shortcutLabel(value, apple)

const emailSendOptions = {button:'Button only', 'Mod+Enter':formatShortcut('Mod+Enter'), Enter:'Enter'}

export function ShortcutKeys({value, mode}: {value: string; mode?: Trigger}) {
  const {keys, separator} = shortcutKeycaps(value, apple)
  return <span className="shortcut-keys">{keys.map((key, index) =>
    <Fragment key={index}>
      {index > 0 && <span className="key-separator">{separator}</span>}
      <kbd><span>{index === 0 && mode ? mode + ' ' : ''}{key}</span></kbd>
    </Fragment>
  )}</span>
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
  const mods = []
  if (apple ? event.metaKey : event.ctrlKey) mods.push('Mod')
  if (event.altKey) mods.push('Alt')
  if (event.shiftKey) mods.push('Shift')
  return [...mods, ...new Set(Array.from(keys).sort())].join('+')
}

export function useKeyBindings(userId: string, mobile: boolean, agentAccess: boolean) {
  const [read, save, storageError] = useShortcutStorage(userId, ariaShortcut('Mod+Enter', apple))
  const raw = read()
  const shortcuts = useMemo(() => parseShortcuts(raw), [raw])
  // ARIA and tooltips use the platform's physical keys. Persistence never does.
  const {bindings, assigned} = useMemo(() => {
    const bindings: Bindings & {email?:string} = {}
    if (shortcuts.email) bindings.email = ariaShortcut(shortcuts.email, apple)
    const assigned = new Map<string, Trigger>()
    for (const [id] of actions) {
      const value = shortcuts.bindings[id]
      if (!value) continue
      const key = ariaShortcut(value, apple)
      bindings[id] = key
      if (id !== 'agent' || agentAccess) assigned.set(key, shortcuts.modes[id] ?? 'Press')
    }
    return {bindings, assigned}
  }, [shortcuts, agentAccess])
  function assign(id: Action, value?: string) {
    const current = parseShortcuts(read())
    if (value) {
      if (!allowed(value)) return formatShortcut(value) + ' is reserved by the system or browser. Try another combination.'
      const conflict = actions.find(([other]) => other !== id && current.bindings[other] === value)
      if (conflict) return formatShortcut(value) + ' is already assigned to ' + conflict[1] + '.'
      current.bindings[id] = value
      if (value.startsWith('Mod+')) delete current.modes[id]
    } else {
      delete current.bindings[id]
      delete current.modes[id]
    }
    return save(serializeShortcuts(current))
  }
  function setMode(id: Action, mode: Trigger) {
    const current = parseShortcuts(read())
    if (!current.bindings[id] || current.bindings[id].startsWith('Mod+')) return
    current.modes[id] = mode
    return save(serializeShortcuts(current))
  }
  function setEmailKey(key: EmailShortcut | 'button') {
    const current = parseShortcuts(read())
    current.email = key === 'button' ? undefined : key
    return save(serializeShortcuts(current))
  }
  return {bindings, emailKey:shortcuts.email ?? 'button', setEmailKey, modes:shortcuts.modes, assigned, assign, setMode, agentAccess, mobile, storageError}
}

// Resolve top-level routes even with the navigation drawer closed. View-specific
// actions still require a visible, enabled target in the current workspace.
export function useDashboardShortcuts(root: RefObject<HTMLElement>, {bindings, assigned, mobile}: ReturnType<typeof useKeyBindings>,
  openPreferences: () => void, toggleSidebar: () => void, navigate: (path: string) => void,
  toggleNotifications: (keyboard: boolean) => void) {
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
        (target instanceof HTMLElement && target.isContentEditable) ||
        (target instanceof Element && target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=combobox], [role=menu]'))
    }
    function dispatch(value: string, event?: KeyboardEvent) {
      if (!root.current) return
      const action = value === bindings.preferences ? openPreferences :
        value === bindings.sidebar ? toggleSidebar :
        mobile && value === bindings.notifications ? () => toggleNotifications(false) :
        value === bindings.messages ? () => navigate('relay') :
        mobile && value === bindings.agent ? () => navigate('agent') :
        mobile && value === bindings.guide ? () => navigate('guide') : null
      // A form submit shortcut (e.g. Relay send) belongs exclusively to its editor.
      const target = action ? null : root.current.querySelector<HTMLElement>(
        '[aria-keyshortcuts="' + CSS.escape(value) + '"]:not([type=submit])')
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
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || blocked(event.composedPath()[0] ?? event.target)) return reset()
      if (event.repeat) return
      // macOS may swallow every keyup in a Command combination. These keys
      // never enter the held map or start a timer, even during recording.
      if (event.ctrlKey || event.metaKey) {
        reset()
        if (modifiers.includes(event.key) || (apple ? event.ctrlKey : event.metaKey)) return
        const key = ordinaryKey(event)
        if (!key) return
        const value = ariaShortcut(chord(event, [key]), apple)
        if (assigned.has(value)) dispatch(value, event)
        return
      }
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
      if (event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey) return reset()
      if (!modifiers.includes(event.key) && !held.delete(event.code || event.key)) return
      const value = pendingRelease
      cancelPending()
      if (value && !event.defaultPrevented && !blocked(event.composedPath()[0] ?? event.target)) dispatch(value, event)
    }
    const events = new AbortController()
    const options = {signal: events.signal}
    window.addEventListener('keydown', onKey, options)
    window.addEventListener('keyup', onRelease, options)
    window.addEventListener('compositionstart', reset, options)
    window.addEventListener('blur', reset, options)
    window.addEventListener('pointerdown', reset, options)
    window.addEventListener('hashchange', reset, options)
    document.addEventListener('visibilitychange', reset, options)
    return () => {
      reset()
      events.abort()
    }
  }, [root, bindings, assigned, mobile, openPreferences, toggleSidebar, navigate, toggleNotifications])
}

export function KeyBindings({emailKey, setEmailKey, bindings, modes, assign, setMode, agentAccess, mobile, storageError}: ReturnType<typeof useKeyBindings>) {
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
    {storageError && <p role="alert">{storageError}</p>}
    {groups.map(group => <section className="ui-settings-group" key={group.title}>
      <h3>{group.title}</h3>
      <div className="settings-card">
        {group.actions.map(([id, title, scope]) => {
          const label = mobile && id === 'agent' ? 'Open Agent' : title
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
                onCompositionStart={clearKeys}
                onKeyDown={event => {
                  if (!active || event.nativeEvent.isComposing || event.keyCode === 229) return
                  if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) return
                  if (event.metaKey || event.ctrlKey) clearKeys()
                  if (modifiers.includes(event.key) || event.key === 'AltGraph') return
                  event.preventDefault()
                  if (event.repeat) return
                  if (event.key === 'Escape') { clearKeys(); warn(''); record(null); return }
                  const key = ordinaryKey(event.nativeEvent)
                  if (!key || (apple ? event.ctrlKey : event.metaKey)) {
                    clearKeys()
                    return warn('Reserved or unsupported key. Try another shortcut.')
                  }
                  warn('')
                  if (event.metaKey || event.ctrlKey) return finish(id, chord(event.nativeEvent, [key]))
                  pressed.current.add(key)
                  setPreview(chord(event.nativeEvent, pressed.current))
                }}
                onKeyUp={event => {
                  if (!active || !preview || event.nativeEvent.isComposing || event.keyCode === 229 || modifiers.includes(event.key)) return
                  event.preventDefault()
                  finish(id, preview)
                }}>
                {shown ? <ShortcutKeys value={shown}/> : active ? 'Press keys...' : 'Set shortcut'}
              </Button>
              {value && <SelectControl disabled={unavailable || /^(Meta|Control)\+/.test(value)} aria-label={'Trigger for ' + label} value={modes[id] ?? 'Press'}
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
              const error = setEmailKey(next)
              warn(error ?? '')
              if (!error) announce('Send email. ' + emailSendOptions[next])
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
