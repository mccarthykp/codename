import type { Conversation, ThreadEntry } from '../core'

export type Selection = {parent:string; active:string; expanded:boolean}
export type Position = {top:number; end:boolean; id?:string; offset?:number}
export type Reading = {
  email:boolean
  // Keep search text only in the current Relay view, out of browser storage.
  search?:{query:string; selected?:{id:string; field:'message'|'body'; start:number}}
  selection?:Selection
  main?:Position
  branch?:Position
  last?:string
  pending:{id:string; parent?:string}[]
}

function position(value?:Position):Position | undefined {
  if (!value || !Number.isFinite(value.top) || value.top < 0 || typeof value.end !== 'boolean') return
  const point:Position = {top:value.top, end:value.end}
  if (typeof value.id === 'string' && Number.isFinite(value.offset)) {
    point.id = value.id
    point.offset = value.offset
  }
  return point
}

function reopen(messages:ThreadEntry[], selected?:Selection):Selection | undefined {
  if (!selected?.expanded || typeof selected.parent !== 'string') return
  const parent = selected.parent
  if (!messages.some(m => m.kind === 'chat' && m.replyTo === parent)) return
  const child = messages.find(m => m.id === selected.active && m.kind === 'chat' && m.replyTo === parent)
  return {parent, active:child?.id ?? parent, expanded:true}
}

export function incoming(entry:ThreadEntry,user:string) {
  return entry.kind === 'mail' ? !entry.own : entry.userId === user
}

export function pendingMessage(entry:ThreadEntry) {
  return {id:entry.id, parent:entry.kind === 'chat' ? entry.replyTo : undefined}
}

// Read only when opening a contact. Each conversation gets its own record,
// so a second tab reading another thread cannot overwrite this one's place.
export function conversationPositions(user:string) {
  const cache = new Map<string,Reading>()
  const scope = [import.meta.env.VITE_RELAY_WORKSPACE || null, user]
  const key = (id:string, email:boolean) =>
    'codename.relay.reading.v1.' + JSON.stringify(email ? [...scope,id,'mail'] : [...scope,id])

  function get(row:Conversation, email = false) {
    const id = key(row.id,email)
    const known = cache.get(id)
    if (known) return known
    const reading:Reading = {email,pending:[]}
    try {
      // Mail positions stay within the tab's session. Never store mail
      // bodies, subjects, sender details, drafts or attachment references.
      const storage = email ? sessionStorage : localStorage
      const saved = JSON.parse(storage.getItem(id) ?? 'null')
      if (saved) {
        reading.main = position(saved.main)
        if (!email) reading.selection = reopen(row.messages,saved.selection)
        if (reading.selection) reading.branch = position(saved.branch)
        if (typeof saved.last === 'string') reading.last = saved.last
        if (typeof saved.pendingFrom === 'string') {
          const start = row.messages.findIndex(m => m.id === saved.pendingFrom)
          const end = row.messages.findIndex(m => m.id === reading.last)
          if (start >= 0 && end >= start) {
            reading.pending = row.messages.slice(start,end+1).filter(m => (m.kind === 'mail') === email && incoming(m,user)).map(pendingMessage)
          }
        }
      }
    } catch { /* Storage may be restricted or a saved position malformed. */ }
    cache.set(id,reading)
    return reading
  }

  function save(id:string, reading:Reading) {
    const {main,branch,selection,last,pending} = reading
    try {
      const storage = reading.email ? sessionStorage : localStorage
      storage.setItem(key(id,reading.email), JSON.stringify({main,branch,selection:selection?.expanded ? selection : undefined,
        last,pendingFrom:pending[0]?.id}))
    } catch { /* The in-memory copy still supports switching conversations. */ }
  }

  return {get, save}
}

export type ConversationPositions = ReturnType<typeof conversationPositions>
