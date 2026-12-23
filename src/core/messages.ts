import { workspaceUsers } from './access.js'
import { skillEvent, skillNoticeParts, type SkillNoticePart } from './skills.js'
import type { DemoState, Notice, Reactions, SkillNotice, User } from './types.js'

export type SkillMessage = SkillNotice & {parts?:SkillNoticePart[]}
export type Message = SkillMessage | Extract<Notice, {kind:'chat'}>

export function messageText(entry:Message) {
  const parts = entry.kind === 'skills' && entry.parts
  return parts ? parts.map(part => part.text).join('') : entry.message
}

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

// Suggestions and promotions appear on both sides of the DM. Only the
// recipient owns unread state and delivery for each stored event.
export function isSentMessage(entry:Notice, userId:string):entry is Message {
  if (!isMessage(entry) || entry.senderId !== userId) return false
  if (entry.kind === 'skills') {
    const action = skillEvent(entry)?.action
    return action === 'suggest' || action === 'promote'
  }
  return !entry.groupId || !!entry.left || entry.participants?.includes(userId) === true
}

export function isGroupNotice(entry:Message) {
  return entry.kind === 'chat' && (!!entry.createdGroup || entry.addedId !== undefined)
}

// Member posts, including threaded replies, support reactions and message actions.
type ChatPost = Extract<Message,{kind:'chat'}> & {deleted?:false; createdGroup?:false; addedId?:never}
export function isChatPost(entry:Notice | undefined): entry is ChatPost {
  return entry?.kind === 'chat' && !entry.deleted && !isGroupNotice(entry)
}

export function isReplyTarget(entry:Notice | undefined): entry is ChatPost & {replyTo?:never} {
  return isChatPost(entry) && entry.replyTo === undefined
}

export interface Conversation {
  id: string
  contact?: User
  participants?: string[]
  groupName?: string
  customName?: string
  left?: boolean
  active: boolean
  messages: Message[]
  unread: string[]
}

export function canLeaveGroup(row:Conversation) {
  return !row.left && (row.participants?.length ?? 0) > 3
}

// Sent and received events are merged separately. On equal timestamps,
// keep a suggestion before its decision for both participants.
function tieOrder(entry:Message) {
  if (entry.kind === 'chat') return entry.sequence ?? 0
  return skillEvent(entry)?.action === 'suggest' ? -1 : 0
}

// Only received messages and the author's own sent chats are visible to this profile.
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
      if (entry.kind === 'skills') {
        const actor = entry.senderId === userId ? 'You' : row.contact?.name ?? 'A former member'
        const event = skillEvent(entry)
        if (event) entry = {...entry,parts:skillNoticeParts(event,actor)}
      }
      row.messages.push(entry)
      return row
    }
    if (!entry.participants) return
    if (entry.left) {
      const viewer = entry.userId === entry.groupId ? entry.senderId : entry.userId
      if (viewer !== userId) return
    } else if (!entry.participants.includes(userId)) return
    const row = group(entry.groupId)
    if (!row.participants) {
      row.participants = entry.participants
      const others = row.participants.filter(id => id !== userId)
      row.customName = entry.groupName
      row.left = entry.left
      row.groupName = row.customName ?? others.map(id => contacts.get(id)?.name ?? 'Former member').join(', ')
      row.active = !row.left && others.length >= 2 && others.every(id => members.has(id))
    }
    // Keep search, preview and the inline notice on the same viewer-specific
    // wording. The stored event remains unchanged.
    if (isGroupNotice(entry)) {
      const actor = entry.senderId === userId ? 'You' : contacts.get(entry.senderId)?.name ?? 'A former member'
      const added = entry.addedId === userId ? 'you' : entry.addedId && contacts.get(entry.addedId)?.name
      const action = entry.createdGroup ? 'created the group' : 'added ' + (added || 'a member') + ' to the chat'
      entry = {...entry,message:actor + ' ' + action}
    }
    row.messages.push(entry)
    return row
  }

  for (const id of members) if (id !== userId) group(id)
  for (const entry of received) {
    if (entry.userId !== userId || !isMessage(entry)) continue
    const row = add(entry,entry.senderId ?? '')
    if (row && !row.left && !entry.read) row.unread.push(entry.id)
  }
  for (const entry of sent) {
    if (isSentMessage(entry,userId)) add(entry,entry.userId)
  }
  for (const row of groups.values()) {
    // Keep a placeholder for frozen reactions and any parent needed to reach them.
    if (row.messages.some(m => m.kind === 'chat' && m.deleted)) {
      const parents = new Set(row.messages.flatMap(m => m.kind === 'chat' && m.replyTo && (!m.deleted || m.reactions) ? [m.replyTo] : []))
      row.messages = row.messages.filter(m => m.kind !== 'chat' || !m.deleted || m.reactions || parents.has(m.id))
    }
    row.messages.reverse().sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || tieOrder(a) - tieOrder(b))
  }
  return groups
}
