import { fold, matchCost, nearWord } from './search.js'
import { workspaceUsers } from './access.js'
import type { DemoState, Notice, Reactions, User } from './types.js'

export type Message = Extract<Notice, {kind:'skills' | 'chat'}>

export function rankedReactions(reactions: Reactions) {
  return Object.entries(reactions).sort(([,a],[,b]) => b.length - a.length)
}

export function isMessage(notice: Notice): notice is Message {
  return notice.kind === 'skills' || notice.kind === 'chat'
}

// Mail and search data belong to the verified session, never the demo store.
export type MailHeader = {id:string; threadId?:string; unread?:boolean; from:string; recipients:string[] | null; subject:string; body?:string; createdAt:string}
export function mailConversationId({threadId,id}:Pick<MailHeader,'threadId'|'id'>) {
  return 'mailto:' + (threadId ? 'thread:' + threadId : 'message:' + id)
}

export type MailHistory = {userId:string; email:string; items:MailHeader[]; directory?:Record<string,string>; realtime?:boolean; searchable?:boolean}
export type ThreadEntry = Message | {
  kind:'mail'; id:string; from:string; own:boolean; message:string; body?:string; createdAt:string
}

export interface Conversation {
  id: string
  contact?: User
  participants?: string[]
  groupName?: string
  active: boolean
  address?: string
  mail?: {subject:string; people:Map<string,string>}
  messages: ThreadEntry[]
  unread: string[]
}

// Only received messages and the author's own sent chats are visible to this profile.
// Keep full threads independent of the filters applied to the contact list.
export function conversations(state: DemoState, userId: string, received: Notice[], sent: Message[], mail?: MailHistory) {
  const groups = new Map<string, Conversation>()
  const contacts = new Map(state.users.map(user => [user.id, user]))
  const members = new Set(workspaceUsers(state).map(user => user.id))
  function group(id: string) {
    let row = groups.get(id)
    if (!row) {
      row = {id, contact:contacts.get(id), active:members.has(id) && id !== userId, messages:[], unread:[]}
      groups.set(id, row)
    }
    return row
  }

  function add(entry:Message, peer:string) {
    if (entry.kind !== 'chat' || !entry.groupId) {
      const row = group(peer)
      row.messages.push(entry)
      return row
    }
    if (!entry.participants?.includes(userId)) return
    const row = group(entry.groupId)
    if (!row.participants || entry.participants.length > row.participants.length) {
      row.participants = entry.participants
      const others = row.participants.filter(id => id !== userId)
      row.groupName = others.map(id => contacts.get(id)?.name ?? 'Former member').join(', ')
      row.active = others.length > 0 && others.every(id => members.has(id))
    }
    row.messages.push(entry.addedId ? {...entry, message:'Added ' + (contacts.get(entry.addedId)?.name ?? 'a member') + ' to the chat'} : entry)
    return row
  }

  for (const id of members) if (id !== userId) group(id)
  for (const entry of received) {
    if (entry.userId !== userId || !isMessage(entry)) continue
    const row = add(entry,entry.senderId ?? '')
    if (row && !entry.read) row.unread.push(entry.id)
  }
  for (const entry of sent) {
    if (entry.kind === 'chat' && entry.senderId === userId) add(entry,entry.userId)
  }
  if (mail?.userId === userId) {
    const self = mail.email.toLowerCase()
    const directory = new Map<string, User>()
    for (const user of contacts.values()) {
      const email = mail.directory?.[user.id] || user.email
      if (members.has(user.id) && email) directory.set(email.toLowerCase(), user)
    }
    // A provider conversation is one sidebar row, even when several members
    // are copied. Never merge unrelated messages just because subjects match.
    const latest = new Map<string, number>()
    const seen = new Set<string>()
    for (const item of mail.items) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      const from = item.from.toLowerCase()
      const own = from === self
      const row = group(mailConversationId(item))
      const subject = item.subject.trim() || '(No subject)'
      row.mail ??= {subject, people:new Map()}
      const others = [from, ...(item.recipients ?? [])].map(a => a.toLowerCase()).filter(a => a && a !== self)
      for (const address of others) {
        row.mail.people.set(directory.get(address)?.id ?? 'mailto:' + address, address)
      }
      if (Date.parse(item.createdAt) > (latest.get(row.id) ?? -Infinity)) {
        latest.set(row.id, Date.parse(item.createdAt))
        row.address = others[0] ?? self
        row.contact = directory.get(row.address)
        row.mail.subject = subject
      }
      const id = 'mail:' + item.id
      row.messages.push({kind:'mail', id, own, from:item.from, message:subject, body:item.body, createdAt:item.createdAt})
      if (!own && item.unread) row.unread.push(id)
    }
  }
  for (const row of groups.values()) {
    // Keep a placeholder for frozen reactions and any parent needed to reach them.
    if (row.messages.some(m => m.kind === 'chat' && m.deleted)) {
      const parents = new Set(row.messages.flatMap(m => m.kind === 'chat' && m.replyTo && (!m.deleted || m.reactions) ? [m.replyTo] : []))
      row.messages = row.messages.filter(m => m.kind !== 'chat' || !m.deleted || m.reactions || parents.has(m.id))
    }
    row.messages.reverse().sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      (a.kind === 'chat' && b.kind === 'chat' ? (a.sequence ?? 0) - (b.sequence ?? 0) : 0))
  }
  return groups
}

type SearchField = {text:string; weight:number; entry?:ThreadEntry; body?:string}

export function indexRelay(rows: Conversation[]) {
  return rows.map(row => {
    const fields: SearchField[] = [{text:fold(row.groupName ?? row.contact?.name ?? row.address ?? 'Agent skills'), weight:0}]
    if (row.contact?.email) fields.push({text:fold(row.contact.email), weight:0})
    for (const address of row.mail?.people.values() ?? []) fields.push({text:fold(address), weight:0})
    for (let i = row.messages.length - 1; i >= 0; i--) {
      const entry = row.messages[i]
      fields.push({entry, text:fold(entry.message), weight:3})
      if (entry.kind === 'mail') {
        fields.push({entry, text:fold(entry.from), weight:1})
        if (entry.body) fields.push({entry, text:fold(entry.body), weight:6, body:entry.body})
      }
    }
    return {row, fields}
  })
}

export type RelayHit = {row:Conversation; match?:ThreadEntry; snippet?:string}

// Literal matches outrank scattered initials. Avoid false positives from
// matching a handful of widely separated letters across an entire email.
export function searchRelay(index:ReturnType<typeof indexRelay>, query:string): RelayHit[] {
  const term = fold(query)
  const words = term.split(' ').filter(Boolean)
  const ranked: (RelayHit & {score:number})[] = []
  for (const {row, fields} of index) {
    let score = Infinity
    let best: SearchField | undefined
    for (const field of fields) {
      const {text, weight} = field
      if (!text || weight >= score) continue
      const offset = text.indexOf(term)
      let cost = offset < 0 ? Infinity : offset > 0 ? 2 : text === term ? 0 : 1
      if (cost === Infinity && words.length > 1 && words.every(word => text.includes(word))) cost = 10
      if (cost === Infinity && text.length <= 256 && score > 12) {
        const gaps = matchCost(text, term)
        if (gaps < 32) cost = 12 + gaps
        else if (term.length <= 64 && nearWord(text, term)) cost = 48
      }
      if (weight + cost < score) {
        best = field
        score = weight + cost
        if (!score) break
      }
    }
    if (!best) continue
    let snippet: string | undefined
    if (best.body) {
      const position = best.text.indexOf(term)
      const start = Math.max(0, (position < 0 ? best.text.indexOf(words[0]) : position) - 36)
      snippet = (start ? '…' : '') + best.body.replace(/\s+/g, ' ').slice(start, start + 180)
    }
    ranked.push({row, score, match:best.entry, snippet})
  }
  return ranked.sort((a,b) => a.score - b.score)
}
