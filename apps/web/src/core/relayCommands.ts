import { isChatPost, isReplyTarget } from './messages.js'
import { notify } from './notify.js'
import { relayFileLimits, type RelayCommand, type DemoState, type Notice, type User } from './types.js'

// Keep the catalog out of the workspace bundle. Accept one emoji sequence,
// including joined faces, tone modifiers, keycaps and subdivision flags.
const reactionGlyph = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\u{1F3F4}[\u{E0061}-\u{E007A}]{2,6}\u{E007F}|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)$/u

type Chat = Extract<Notice, {kind:'chat'}>

function directPair(entry:Chat, actor:string, peer:string) {
  return !entry.groupId && (entry.senderId === actor && entry.userId === peer ||
    entry.senderId === peer && entry.userId === actor)
}

function chatGroup(state:DemoState, groupId:string, actor:string, allowArchived = false) {
  const group = state.notifications.find((row):row is Chat => row.kind === 'chat' && row.groupId === groupId)
  if (!group?.participants?.includes(actor)) throw new Error('This conversation is unavailable.')
  if (group.participants.length < 3) throw new Error('This action requires at least three participants.')
  if (!allowArchived && !group.participants.every(id => Array.isArray(state.grants[id]))) throw new Error('This conversation is archived.')
  return {groupId, participants:group.participants, ...(group.groupName && {groupName:group.groupName})}
}

export function chatNameError(value:string) {
  if (typeof value !== 'string' || !value.trim()) return 'Enter a conversation name.'
  if (/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(value)) return 'Remove control characters from the conversation name.'
  return Array.from(value.trim()).length > 80 ? 'Use up to 80 characters.' : ''
}

function canChangeChat(state:DemoState, entry:Chat, actor:string) {
  if (!isChatPost(entry)) return false
  if (entry.groupId) return entry.participants?.includes(actor) && entry.participants.length >= 3 &&
    entry.participants.every(id => Array.isArray(state.grants[id]))
  const peer = entry.senderId === actor ? entry.userId : entry.senderId
  return directPair(entry, actor, peer) && Array.isArray(state.grants[peer])
}

export function applyRelayCommand(current: DemoState, userId: string, command: RelayCommand,
  members: User[], hasDelegation: boolean, at: string): DemoState {
  if (command.type === 'createChatGroup') {
    const {memberIds, groupId} = command
    if (typeof groupId !== 'string' || !/^group:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(groupId) ||
        current.notifications.some(row => row.kind === 'chat' && row.groupId === groupId)) {
      throw new Error('This conversation is unavailable.')
    }
    const participants = Array.isArray(memberIds) ? [userId, ...memberIds] : []
    const available = new Set(members.map(user => user.id))
    if (participants.length < 3 || participants.length > available.size || !participants.every(id => available.delete(id))) {
      throw new Error('Choose at least two other active workspace members.')
    }
    // A group always starts empty. Direct conversations stay private.
    const next = {...current, notifications:[...current.notifications]}
    notify(next, groupId, 'Created the group', at, {kind:'chat', senderId:userId, groupId,
      participants, createdGroup:true, readBy:[userId]})
    if (!hasDelegation) delete next.delegation
    return next
  }
  if (command.type === 'addChatMember' || command.type === 'renameChat' ||
      command.type === 'leaveChat' || command.type === 'removeChatMember') {
    // An archived group can recover when a departed workspace member is removed.
    const group = chatGroup(current, command.groupId, userId, command.type === 'leaveChat' || command.type === 'removeChatMember')
    let leaving: string | undefined
    if (command.type === 'addChatMember') {
      const {memberId} = command
      if (group.participants.includes(memberId) || !members.some(member => member.id === memberId)) {
        throw new Error('Choose another active workspace member.')
      }
      group.participants = [...group.participants, memberId]
    } else if (command.type === 'renameChat') {
      const error = chatNameError(command.name)
      if (error) throw new Error(error)
      group.groupName = command.name.trim()
    } else {
      if (group.participants.length < 4) throw new Error('At least three members must remain in the group.')
      leaving = command.type === 'leaveChat' ? userId : command.memberId
      if (command.type === 'removeChatMember' && leaving === userId) throw new Error('Choose another member to remove.')
      if (!group.participants.includes(leaving)) throw new Error('This member is no longer in the conversation.')
      group.participants = group.participants.filter(id => id !== leaving)
    }
    // Keep a read-only copy for the departing member. Future changes to the
    // live conversation must never reach this copy or generate new alerts.
    const history:Chat[] = []
    const notifications = current.notifications.map(row => {
      if (row.kind !== 'chat' || row.groupId !== group.groupId) return row
      let readBy = row.readBy
      if (leaving) {
        const {readBy:readers, ...snapshot} = row
        history.push({...snapshot, ...group, left:true, read:true, userId:row.senderId === leaving ? group.groupId : leaving})
        readBy = readers?.filter(id => id !== leaving)
      } else if (command.type === 'addChatMember') {
        // Sharing history does not deliver it again as new messages.
        readBy = [...(readBy ?? [row.senderId]), command.memberId]
      }
      return {...row, ...group, readBy}
    })
    const next = {...current, notifications}
    if (leaving) {
      next.leftChats = {...current.leftChats, [leaving]:[...history, ...(current.leftChats?.[leaving] ?? [])]}
    } else if (command.type === 'addChatMember') {
      const {groupId, memberId} = command
      const previous = current.leftChats?.[memberId]
      if (previous) {
        next.leftChats = {...current.leftChats, [memberId]:previous.filter(row => row.groupId !== groupId)}
      }
      notify(next, groupId, 'Member added', at, {kind:'chat', senderId:userId, ...group, addedId:memberId, readBy:group.participants})
    }
    if (!hasDelegation) delete next.delegation
    return next
  }
  if (command.type === 'editMessage' || command.type === 'deleteMessage') {
    const index = current.notifications.findIndex(n => n.id === command.messageId)
    const entry = current.notifications[index]
    if (entry?.kind !== 'chat' || entry.senderId !== userId || !canChangeChat(current, entry, userId)) {
      throw new Error('Only the sender can change this message.')
    }
    const notifications = [...current.notifications]
    if (command.type === 'editMessage') {
      const text = typeof command.message === 'string' && command.message.trim()
      if (!text || text.length > 8000) throw new Error('Enter a message of up to 8,000 characters.')
      notifications[index] = {...entry, message:text, edited:true}
    } else {
      // Retain the thread link without retaining its contents or unread state.
      const {kind, id, senderId, userId:recipient, createdAt, replyTo, reactions} = entry
      notifications[index] = {kind, id, senderId, userId:recipient, createdAt, replyTo, reactions,
        ...(entry.groupId && {groupId:entry.groupId, participants:entry.participants, groupName:entry.groupName, readBy:entry.participants}),
        message:'Message deleted', read:true, deleted:true}
    }
    const next = {...current, notifications}
    if (!hasDelegation) delete next.delegation
    return next
  }
  if (command.type === 'toggleReaction') {
    const {messageId, emoji} = command
    const index = current.notifications.findIndex(item => item.id === messageId)
    const message = current.notifications[index]
    if (message?.kind !== 'chat' || !canChangeChat(current, message, userId)) {
      throw new Error('This message is unavailable.')
    }
    if (typeof emoji !== 'string' || emoji.length > 32 || !reactionGlyph.test(emoji)) {
      throw new Error('Choose a single emoji.')
    }
    // Update the original event under the repository lock. No new unread item
    // or change in conversation order when a participant reacts.
    const ids = message.reactions?.[emoji] ?? []
    const removing = ids.includes(userId)
    // Preserve first use for ties. The view ranks glyphs by their current count.
    const reactions = {...message.reactions}
    reactions[emoji] = removing ? ids.filter(id => id !== userId) : [...ids, userId]
    if (!reactions[emoji].length) delete reactions[emoji]
    const notifications = [...current.notifications]
    notifications[index] = {...message, reactions:Object.keys(reactions).length ? reactions : undefined}
    const next = {...current, notifications}
    if (!hasDelegation) delete next.delegation
    return next
  }
  if (command.type === 'sendMessage') {
    const {recipientId, replyTo} = command
    const group = typeof recipientId === 'string' && recipientId.startsWith('group:')
      ? chatGroup(current, recipientId, userId) : undefined
    if (!group && !members.some(user => user.id === recipientId && user.id !== userId)) {
      throw new Error('Choose another active workspace member.')
    }
    if (replyTo !== undefined) {
      const parent = current.notifications.find(item => item.id === replyTo)
      if (!isReplyTarget(parent) ||
        !(group ? parent.groupId === recipientId : directPair(parent, userId, recipientId))) {
        throw new Error('Choose a message from this conversation to reply to.')
      }
    }
    const ids = command.attachments ?? []
    if (!Array.isArray(ids) || ids.length > relayFileLimits.count || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))) {
      throw new Error('Invalid file selection.')
    }
    const fallback = ids.length ? ids.length + (ids.length === 1 ? ' attachment' : ' attachments') : ''
    const message = command.message.trim() || fallback
    if (!message || message.length > 8000) throw new Error('Enter a message of up to 8,000 characters.')
    // Store one event. The author sees its sent copy without a second unread record.
    const next = {...current, notifications:[...current.notifications]}
    notify(next, recipientId, message, at, {kind:'chat', senderId:userId,
      ...(group && {...group, readBy:[userId]}),
      ...(replyTo && {replyTo}), ...(ids.length && {attachments:[...ids]})})
    if (!hasDelegation) delete next.delegation
    return next
  }
  throw new Error('Unknown Relay command.')
}
