export const groups = [
  { title: 'Dashboard', actions: [
    ['notifications', 'Toggle notifications'],
    ['agent', 'Toggle Agent pane'],
    ['sidebar', 'Toggle sidebar'],
    ['preferences', 'Open preferences'],
    ['messages', 'Open messages', 'Relay'],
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
export const actions = groups.flatMap<BindingRow>(group => group.actions)
export type Action = typeof actions[number][0]
export type Bindings = Partial<Record<Action, string>>
export const triggers = ['Press', 'Release', 'Hold'] as const
export type Trigger = typeof triggers[number]
export type EmailShortcut = 'Enter' | 'Mod+Enter'
export type Shortcuts = {email?: EmailShortcut; bindings: Bindings; modes: Partial<Record<Action, Trigger>>}

// Keep the primary modifier abstract except at the DOM boundary.
export function ariaShortcut(value: string, apple: boolean) {
  return value.replace(/^Mod\+/, apple ? 'Meta+' : 'Control+')
}

export function shortcutKeycaps(value: string, apple: boolean) {
  const keys = ariaShortcut(value, apple).split('+')
  if (keys[0] === 'Meta') return {keys:['⌘', ...keys.slice(1)], separator:' '}
  if (keys[0] === 'Control') return {keys:['Ctrl', ...keys.slice(1)], separator:'+'}
  return {keys, separator:' + '}
}

export function shortcutLabel(value: string, apple: boolean) {
  const {keys, separator} = shortcutKeycaps(value, apple)
  return keys.join(separator)
}

export const nativeKeys = new Set(['Tab', 'Escape', 'AltGraph', 'Dead', 'Process', 'Unidentified',
  'CapsLock', 'ScrollLock', 'NumLock', 'PrintScreen', 'ContextMenu', 'Pause'])

// Allow Mod+A, M, N, S and K by explicit choice only.
// A browser or OS may still consume a shortcut before the page receives it.
const reserved: Record<string, string> = {
  '': 'F1 F3 F5 F6 F7 F10 F11 F12',
  Alt: 'A D E F ArrowUp ArrowDown ArrowLeft ArrowRight Home Space F4',
  'Alt+Shift': 'A B I N T',
  Mod: 'C D E F G H J L O P Q R T U V W X Y Z 0 1 2 3 4 5 6 7 8 9 F4 F5 F6 F11 F12 Home End ArrowLeft ArrowRight ArrowUp ArrowDown = Plus - [ ] Space ,',
  'Mod+Shift': 'A B C D E G H I J L M N O P Q R S T U V W Y Z 3 4 5 6 Delete F5 = Plus F6 Space [ ]',
  'Mod+Alt': 'D F H I J L M P S U V W Delete ArrowUp ArrowDown ArrowLeft ArrowRight',
  Shift: 'F5 F10',
}
const modifiers = ['Mod', 'Alt', 'Shift']
const encoder = new TextEncoder()

// Ordinary keys in a chord have one stable order. A primary shortcut always
// has one ordinary key so that it can fire immediately on keydown.
export function allowed(value: string) {
  const parts = value.split('+')
  const mods = modifiers.filter(key => parts.includes(key))
  const keys = parts.slice(mods.length)
  const prefix = mods.join('+')
  if (encoder.encode(value).length > 128 || !keys.length || (mods.includes('Mod') && keys.length !== 1) ||
      new Set(parts).size !== parts.length || [...mods, ...keys.sort()].join('+') !== value) return false
  return keys.every(key => !nativeKeys.has(key) && !['Control', 'Meta', 'Ctrl', 'Cmd', 'Command'].includes(key) &&
    (/^[^\s+\p{C}a-z]$/u.test(key) || /^[A-Z][a-zA-Z0-9]{1,31}$/.test(key)) &&
    !reserved[prefix]?.split(' ').includes(key))
}

// Older local profiles stored ARIA strings instead of portable bindings.
function portable(value: string) {
  return value.replace(/^Alt\+Meta\+/, 'Mod+Alt+').replace(/^(Control|Meta)\+/, 'Mod+')
}

export function parseShortcuts(raw: string | null): Shortcuts {
  let data
  try { data = raw && JSON.parse(raw) } catch { /* Ignore an unreadable preference. */ }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {}
  const bindings: Bindings = {}
  const modes: Shortcuts['modes'] = {}
  const taken = new Set<string>()
  for (const [id] of actions) {
    if (typeof data[id] !== 'string') continue
    const value = portable(data[id])
    if (!allowed(value) || taken.has(value)) continue
    bindings[id] = value
    taken.add(value)
    if (!value.startsWith('Mod+') && triggers.includes(data.modes?.[id])) modes[id] = data.modes[id]
  }
  // Email is local to its editor and must never trigger a global action.
  if (data.email === 'Enter' || data.email === 'Mod+Enter') return {bindings, modes, email:data.email}
  return {bindings, modes}
}

export function serializeShortcuts({bindings, modes, email}: Shortcuts) {
  return JSON.stringify({...bindings, modes, email})
}
