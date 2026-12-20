import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { preference, usePreference } from './usePreference'

export const emailSendOptions = {
  button: 'Button only',
  'Control+Enter': 'Ctrl + Enter',
  'Meta+Enter': 'Command + Enter',
  Enter: 'Enter',
} as const

// Unknown or unavailable settings must never turn a newline into a send.
export function useEmailShortcut(userId: string) {
  const key = 'codename.relay.email-send.v1.' + JSON.stringify([import.meta.env.VITE_RELAY_WORKSPACE || null, userId])
  return usePreference(useMemo(() => preference(key, value =>
    value && Object.hasOwn(emailSendOptions, value) ? value as keyof typeof emailSendOptions : 'button'), [key]))
}

const update = 'codename:emoji-preference'
function subscribe(refresh: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key == null || event.key.startsWith('codename.relay.emoji.')) refresh()
  }
  window.addEventListener(update, refresh)
  window.addEventListener('storage', changed)
  return () => {
    window.removeEventListener(update, refresh)
    window.removeEventListener('storage', changed)
  }
}

// Match other demo preferences. Both the open draft and Settings subscribe to
// the same per-profile value, including changes made in another tab.
export function useEmojiPreference(userId: string) {
  const key = 'codename.relay.emoji.' + userId
  const read = useCallback(() => {
    try { return localStorage.getItem(key) !== 'off' } catch { return true }
  }, [key])
  const enabled = useSyncExternalStore(subscribe, read)
  return [enabled, () => {
    localStorage.setItem(key, enabled ? 'off' : 'on')
    window.dispatchEvent(new Event(update))
  }] as const
}

const sessionTones = new Map<string, number>()

// The same choice drives chat, email, shortcode completion and reactions.
export function useEmojiTone(userId: string) {
  const key = 'codename.relay.emoji.tone.' + userId
  const read = useCallback(() => {
    if (sessionTones.has(key)) return sessionTones.get(key)!
    try {
      const value = Number(localStorage.getItem(key))
      return Number.isInteger(value) && value >= 0 && value <= 5 ? value : 0
    } catch { return 0 }
  }, [key])
  const tone = useSyncExternalStore(subscribe, read)
  const choose = useCallback((next:number) => {
    try {
      localStorage.setItem(key, String(next))
      sessionTones.delete(key)
    } catch { sessionTones.set(key, next) }
    window.dispatchEvent(new Event(update))
  }, [key])
  return [tone, choose] as const
}
