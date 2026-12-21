import type { Message } from '../core'

export type ThreadFlags = {pinned?:boolean; muted?:boolean; unread?:boolean; cleared?:number}
export type ThreadAction = 'pin'|'unpin'|'mute'|'unmute'|'unread'|'read'|'delete'|'readAll'
export type ThreadChange = {peer:string; action:ThreadAction; through?:number}
type Snapshot = {revision:number; threads:Record<string,ThreadFlags>}
const workspace = import.meta.env.VITE_RELAY_WORKSPACE
const external = (id:string) => id.startsWith('mailto:')

export function threadPeer(message:Message) {
  return message.kind === 'chat' ? message.groupId ?? message.senderId : message.senderId ?? ''
}

// Keep external mailbox identifiers out of both persistent demo storage and
// the Relay chat service, just as we do for saved reading positions.
function read(key:string, mail:boolean) {
  try {
    const storage = mail ? sessionStorage : localStorage
    const entries = new Map<string,ThreadFlags>(JSON.parse(storage.getItem(key) ?? '[]'))
    for (const [id,flags] of entries) {
      if (external(id) !== mail || !flags || typeof flags !== 'object') entries.delete(id)
    }
    return entries
  } catch { return new Map<string,ThreadFlags>() }
}

export function threadSettings(user:string) {
  const key = 'codename.relay.threads.v1.' + JSON.stringify([workspace || null,user])
  let revision = 0
  let chats = workspace ? new Map<string,ThreadFlags>() : read(key,false)
  let mail = read(key,true)
  let snapshot = new Map([...chats,...mail])
  const refresh = () => { snapshot = new Map([...chats,...mail]) }
  function merge(next:Snapshot) {
    if (next.revision <= revision) return false
    revision = next.revision
    chats = new Map(Object.entries(next.threads))
    refresh()
    return true
  }
  function watch(emit:()=>void) {
    function sync(e:StorageEvent) {
      if (e.key !== null && e.key !== key) return
      if (e.storageArea === sessionStorage) mail = read(key,true)
      else if (!workspace) chats = read(key,false)
      else return
      refresh()
      emit()
    }
    window.addEventListener('storage',sync)
    return () => window.removeEventListener('storage',sync)
  }
  function local({peer,action,through}:ThreadChange) {
    const save = (isMail:boolean) => {
      const entries = read(key,isMail)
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
      const storage = isMail ? sessionStorage : localStorage
      if (entries.size) storage.setItem(key,JSON.stringify([...entries]))
      else storage.removeItem(key)
      if (isMail) mail = entries
      else chats = entries
    }
    if (!workspace && !external(peer)) save(false)
    if (external(peer) || action === 'readAll' && mail.size) save(true)
    refresh()
  }
  return {get:() => snapshot, merge, watch, local}
}
