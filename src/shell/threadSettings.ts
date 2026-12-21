import type { Message } from '../core'

export type ThreadFlags = {pinned?:boolean; muted?:boolean; unread?:boolean; cleared?:number}
export type ThreadAction = 'pin'|'unpin'|'mute'|'unmute'|'unread'|'read'|'delete'|'readAll'
export type ThreadChange = {peer:string; action:ThreadAction; through?:number}
type Snapshot = {revision:number; threads:Record<string,ThreadFlags>}
const workspace = import.meta.env.VITE_RELAY_WORKSPACE

export function threadPeer(message:Message) {
  return message.kind === 'chat' ? message.groupId ?? message.senderId : message.senderId ?? ''
}

function read(key:string) {
  try {
    const entries = new Map<string,ThreadFlags>(JSON.parse(localStorage.getItem(key) ?? '[]'))
    for (const [id,flags] of entries) {
      if (typeof id !== 'string' || !flags || typeof flags !== 'object') entries.delete(id)
    }
    return entries
  } catch { return new Map<string,ThreadFlags>() }
}

export function threadSettings(user:string) {
  const key = 'codename.relay.threads.v1.' + JSON.stringify([workspace || null,user])
  let revision = 0
  let snapshot = workspace ? new Map<string,ThreadFlags>() : read(key)
  function merge(next:Snapshot) {
    if (next.revision <= revision) return false
    revision = next.revision
    snapshot = new Map(Object.entries(next.threads))
    return true
  }
  function watch(emit:()=>void) {
    if (workspace) return () => {}
    function sync(e:StorageEvent) {
      if (e.storageArea !== localStorage || (e.key !== null && e.key !== key)) return
      snapshot = read(key)
      emit()
    }
    window.addEventListener('storage',sync)
    return () => window.removeEventListener('storage',sync)
  }
  function local({peer,action,through}:ThreadChange) {
    const entries = read(key)
    if (action === 'readAll') {
      for (const [id,v] of entries) if (v.unread) {
        delete v.unread
        if (!Object.keys(v).length) entries.delete(id)
      }
    } else {
      const flags = entries.get(peer) ?? {}
      switch (action) {
        case 'pin': case 'unpin': flags.pinned = action === 'pin' || undefined; break
        case 'mute': case 'unmute': flags.muted = action === 'mute' || undefined; break
        case 'read': case 'unread': flags.unread = action === 'unread' || undefined; break
      }
      if (action === 'delete') entries.set(peer,{cleared:Math.max(through!,flags.cleared ?? 0)})
      else if (Object.values(flags).some(Boolean)) entries.set(peer,flags)
      else entries.delete(peer)
    }
    if (entries.size) localStorage.setItem(key,JSON.stringify([...entries]))
    else localStorage.removeItem(key)
    snapshot = entries
  }
  return {get:() => snapshot, merge, watch, local}
}
