import { fold, matchCost, nearWord } from './search.js'
import { workspaceUsers } from './access.js'
import type { DemoState, Notice, Reactions, User } from './types.js'

export type Message = Extract<Notice, {kind:'skills' | 'chat'}>

// Use the same label for display and download, including files saved before
// the server rejected path separators and bidirectional control characters.
export function attachmentName(name:string) {
  if (!name || name === '.' || name === '..') return 'attachment'
  return name.replace(/[/\\\p{Cc}\p{Bidi_Control}]/gu, '_')
}

export function rankedReactions(reactions: Reactions) {
  return Object.entries(reactions).sort(([,a],[,b]) => b.length - a.length)
}

export function isMessage(notice: Notice): notice is Message {
  return notice.kind === 'skills' || notice.kind === 'chat'
}

export interface Conversation {
  id: string
  contact?: User
  participants?: string[]
  groupName?: string
  active: boolean
  messages: Message[]
  unread: string[]
}

// Only received messages and the author's own sent chats are visible to this profile.
// Keep full threads independent of the filters applied to the contact list.
export function conversations(state: Pick<DemoState, 'users' | 'grants'>, userId: string, received: Notice[], sent: Message[]) {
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

type SearchField = {text:string; weight:number; entry?:Message}

export function indexRelay(rows: Conversation[]) {
  return rows.map(row => {
    const fields: SearchField[] = [{text:fold(row.groupName ?? row.contact?.name ?? 'Agent skills'), weight:0}]
    if (row.contact?.email) fields.push({text:fold(row.contact.email), weight:0})
    for (let i = row.messages.length - 1; i >= 0; i--) {
      const entry = row.messages[i]
      fields.push({entry, text:fold(entry.message), weight:3})
    }
    return {row, fields}
  })
}

export type RelayHit = {row:Conversation; match?:Message}

// Literal matches outrank scattered initials. Avoid false positives from
// matching a handful of widely separated letters across a long message.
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
    ranked.push({row, score, match:best.entry})
  }
  return ranked.sort((a,b) => a.score - b.score)
}
