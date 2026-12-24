import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from '../core'

const prefix = 'codename:demo:presence:'
const Presence = createContext<{self: string; online: ReadonlySet<string>}>({self:'', online:new Set()})

// One shared lock per open tab. Locks also disappear on a crash, and closing one
// of several tabs for a member cannot sign the others out. No persistent roster.
export function PresenceProvider({userId, children}: {userId:string; children:ReactNode}) {
  const [online, setOnline] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (!navigator.locks || !window.BroadcastChannel) return
    let leave: (() => void) | undefined
    function join() {
      if (leave) return
      const channel = new BroadcastChannel(prefix)
      let generation = 0
      let afterLeave: number | undefined
      async function refresh() {
        const request = ++generation
        const locks = await navigator.locks.query().catch(() => null)
        if (!locks) return
        if (request !== generation) return
        const next = new Set<string>()
        for (const {name} of locks.held ?? []) {
          if (name?.startsWith(prefix)) next.add(name.slice(prefix.length))
        }
        setOnline(previous => previous.size === next.size && [...next].every(id => previous.has(id)) ? previous : next)
      }
      channel.onmessage = event => {
        if (event.data === 'join') return void refresh()
        // A page entering Safari’s back/forward cache can freeze before the
        // lock release promise settles. Query from the remaining tab instead.
        clearTimeout(afterLeave)
        afterLeave = window.setTimeout(refresh, 80)
      }
      const abort = new AbortController()
      window.addEventListener('focus', refresh, {signal:abort.signal})
      leave = () => {
        generation++
        clearTimeout(afterLeave)
        channel.postMessage('leave')
        channel.close()
        abort.abort()
        leave = undefined
      }
      navigator.locks.request(prefix + userId, {mode:'shared'}, async () => {
        if (abort.signal.aborted) return
        channel.postMessage('join')
        void refresh()
        await new Promise<void>(resolve => abort.signal.addEventListener('abort', () => resolve(), {once:true}))
      }).catch(() => { /* Presence is best effort if the browser restricts shared locks. */ })
    }
    const hide = () => leave?.()
    join()
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', join)
    return () => {
      hide()
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', join)
    }
  }, [userId])
  const value = useMemo(() => ({self:userId, online}), [userId, online])
  return <Presence.Provider value={value}>{children}</Presence.Provider>
}

export function usePresence(user: User) {
  const {self, online} = useContext(Presence)
  const own = user.id === self
  // A recorded clock state always takes precedence over inferred presence.
  const clockedIn = user.clockedIn ?? (own || online.has(user.id))
  return clockedIn ? 'available' : own ? 'clocked-out' : 'away'
}
