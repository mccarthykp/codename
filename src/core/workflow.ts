import { activeDelegation, agentPermissions, can, canUseAgent, findRole, isWorkspaceAdmin, permissionPrerequisite, requirePermission, rolePermissions, workspaceRoles, workspaceUsers } from './access.js'
import { quotes, suppliers } from './catalog.js'
import { getFinance } from './finance.js'
import { editOrgChart, removeOrgMember } from './orgChart.js'
import { isChatPost } from './messages.js'
import { availableModels, modelProvider, normalizeWorkspaceModel, pruneModelChoices } from './agent.js'
import { normalizeAccent } from './accent.js'
import { isBuiltInSkill, isPromotedSkill, skillNameKey, skillNoticeParts, workspaceSkills } from './skills.js'
import { modelSession, relayFileLimits, skillLimits } from './types.js'
import type { AgentSkill, Command, DemoState, Notice, NoticeTarget, OrderStatus, Permission, RoleDefinition, SkillCandidate, SkillEvent, WorkspaceSkill } from './types.js'

const transitions: Record<OrderStatus, OrderStatus[]> = {
  pending: ['approved', 'declined'],
  approved: ['issued'],
  issued: ['shipped'],
  shipped: ['received'],
  received: [],
  declined: [],
}

function validatePermissions(allowed: Permission[], permissions: Permission[], fixed = false): Permission[] {
  if (permissions.some(permission => !allowed.includes(permission))) {
    throw new Error('Select permissions available for this role.')
  }
  const grants = new Set(permissions)
  if (fixed && grants.size !== allowed.length) {
    throw new Error('Workspace administrator access is fixed.')
  }
  for (const permission of grants) {
    const required = permissionPrerequisite(permission)
    if (required && !grants.has(required)) {
      throw new Error(required === 'finance'
        ? 'Finance access is required for approvals and financing requests.'
        : 'View org chart access is required to edit the org chart.')
    }
  }
  return allowed.filter(permission => grants.has(permission))
}

// Turning AI off suspends existing assignments. Allow removal and unrelated
// edits while it is off, but reject new grants, including from stale editors.
function checkAgentGrants(state: DemoState, permissions: Permission[], previous: Permission[] = []) {
  if (!permissions.some(item => agentPermissions.includes(item) && !previous.includes(item))) return
  if (state[modelSession] !== undefined) throw new Error('Hosted model access is managed on the server.')
  if (state.workspaceModel?.enabled !== true) throw new Error('Turn on AI features before granting Agent access.')
}

function shortText(value: string): string {
  if (typeof value !== 'string' || value.trim().length > 240) throw new Error('Use up to 240 characters.')
  return value.trim()
}

export function profilePhoneError(phone: string) {
  if (phone === '') return ''
  // North American numbers use ten digits. Area and exchange codes begin with 2–9.
  return typeof phone === 'string' && /^[2-9]\d{2}[2-9]\d{6}$/.test(phone)
    ? '' : 'Please enter a valid phone number.'
}

function validateSkill(name: string, instructions: string) {
  name = name.trim()
  instructions = instructions.trim()
  if (!name || !instructions) throw new Error('Enter a skill name and instructions.')
  if (name.length > skillLimits.name || instructions.length > skillLimits.instructions || /[\r\n]/.test(name)) {
    throw new Error('Shorten the skill name or instructions.')
  }
  return {name, instructions}
}

function checkWorkspaceName(state: DemoState, name: string, editing?: WorkspaceSkill) {
  const key = skillNameKey(name)
  if (workspaceSkills(state.workspaceSkills).some(item => item !== editing && skillNameKey(item.name) === key)) {
    throw new Error('A workspace skill already has this name.')
  }
}

function matchesSkillRevision(revision: number, expected: number) {
  return Number.isSafeInteger(revision) && revision >= 0 && revision < Number.MAX_SAFE_INTEGER && revision === expected
}

function publishSkill(state: DemoState, skill: {name: string; instructions: string}, at: string, source?: AgentSkill | SkillCandidate) {
  checkWorkspaceName(state, skill.name)
  const reviewed = source && 'enabledFor' in source
  if (reviewed && (isBuiltInSkill(source.id) || state.workspaceSkills?.some(item =>
    item.id === source.id || item.sourceId === source.sourceId))) throw new Error('This skill is already in the workspace.')
  // Keep one ID and an increasing revision across promotion and re-review.
  state.workspaceSkills = [...(state.workspaceSkills ?? []), {
    id:reviewed ? source.id : crypto.randomUUID(), name:skill.name, description:skill.instructions,
    sourceId:reviewed ? source.sourceId : source?.id,
    submittedBy:reviewed ? source.submittedBy : source?.userId,
    submittedName:reviewed ? source.submittedName ?? source.name : source?.name,
    createdAt:reviewed ? source.createdAt : at, revision:reviewed ? source.revision + 1 : 0,
  }]
}

function notify(state: DemoState, userId: string, message: string, createdAt: string, target: NoticeTarget = {kind: 'profile'}) {
  if (!state.grants[userId] && !(target.kind === 'chat' && target.groupId === userId)) return
  // Removing a submission must never recycle its link or collide with a surviving notice.
  const id = 'notice-' + crypto.randomUUID()
  state.notifications.unshift({ id, userId, message, createdAt, ...target, read: false })
}

function notifySkill(state:DemoState, userId:string, senderId:string, at:string, skill:SkillEvent) {
  const text = skillNoticeParts(skill).map(part => part.text).join('')
  notify(state,userId,text,at,{kind:'skills',senderId,skill})
}

function notifyTeam(state: DemoState, permission: Permission, message: string, at: string, target: NoticeTarget, exceptUserId?: string) {
  for (const user of workspaceUsers(state)) {
    if (user.id !== exceptUserId && can(state, user.id, permission, Date.parse(at))) notify(state, user.id, message, at, target)
  }
}

// Changing a role can revoke grants, but never turns on a permission for a member.
function updateMembers(state: DemoState, role: RoleDefinition, at: string) {
  for (const user of workspaceUsers(state)) {
    if (user.role !== role.id) continue
    const previous = state.grants[user.id]!
    const retained = previous.filter(permission => role.permissions.includes(permission))
    if (user.title !== role.name || retained.length !== previous.length) {
      notify(state, user.id, 'Your workspace role or permissions have been updated.', at)
    }
    user.title = role.name
    state.grants[user.id] = retained
  }
}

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

/** Returns a new snapshot only after the complete command passes validation. */
export function applyCommand(current: DemoState, userId: string, command: Command, at = new Date().toISOString()): DemoState {
  const members = workspaceUsers(current)
  const actor = members.find(user => user.id === userId)
  if (!actor) throw new Error('This profile is not in the workspace.')
  const now = Date.parse(at)
  const delegation = activeDelegation(current, now)
  if (command.type === 'placeOrgMember' || command.type === 'setOrgParent' || command.type === 'removeOrgMember') {
    requirePermission(current, userId, 'people.org-chart.edit', now)
    if (!members.some(user => user.id === command.userId)) throw new Error('Choose a current workspace member.')
    const next = {...current, orgChart:editOrgChart(current.orgChart ?? [], command)}
    if (!delegation) delete next.delegation
    return next
  }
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
    if (!delegation) delete next.delegation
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
    if (!delegation) delete next.delegation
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
    if (!delegation) delete next.delegation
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
    if (!delegation) delete next.delegation
    return next
  }
  if (command.type === 'sendMessage') {
    const {recipientId, replyTo} = command
    const group = typeof recipientId === 'string' && recipientId.startsWith('group:')
      ? chatGroup(current, recipientId, userId) : undefined
    if (!group && !members.some(user => user.id === recipientId && user.id !== actor.id)) {
      throw new Error('Choose another active workspace member.')
    }
    if (replyTo !== undefined) {
      const parent = current.notifications.find(item => item.id === replyTo)
      if (!isChatPost(parent) || parent.replyTo !== undefined ||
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
    notify(next, recipientId, message, at, {kind:'chat', senderId:actor.id,
      ...(group && {...group, readBy:[userId]}),
      ...(replyTo && {replyTo}), ...(ids.length && {attachments:[...ids]})})
    if (!delegation) delete next.delegation
    return next
  }
  if (command.type === 'read' || command.type === 'readMany') {
    // Acknowledge the exact rows the user saw, even if another tab has
    // since added notices. Validate ownership for the whole batch.
    const ids = new Set(command.type === 'read' ? [command.notificationId] : command.notificationIds)
    const notifications = current.notifications.map(row => {
      if (row.kind === 'chat' && row.groupId) {
        if (!row.participants?.includes(userId) || !ids.delete(row.id) || row.readBy?.includes(userId)) return row
        return {...row, readBy:[...(row.readBy ?? []), userId]}
      }
      if (row.userId !== userId || !ids.delete(row.id) || row.read) return row
      return {...row, read:true}
    })
    if (ids.size) throw new Error('Notification unavailable for this profile.')
    const next = {...current, notifications}
    if (!delegation) delete next.delegation
    return next
  }
  const next = structuredClone(current)
  const admin = isWorkspaceAdmin(current, userId)
  if (!delegation) delete next.delegation
  switch (command.type) {
    case 'saveSkill':
    case 'suggestSkill':
    case 'deleteSkill': {
      if (!canUseAgent(current, userId, now)) throw new Error('Agent access is required to manage skills.')
      const skill = next.skills.find(item => item.id === command.id && item.userId === userId)
      if (command.id !== undefined && !skill) throw new Error('This skill is no longer available.')
      if (command.type === 'deleteSkill') {
        next.skills = next.skills.filter(item => item !== skill)
        break
      }
      if (command.type === 'suggestSkill') {
        if (!skill) throw new Error('This skill is no longer available.')
        if (next.skillCandidates?.some(item => item.sourceId === skill.id) || next.workspaceSkills?.some(item => item.sourceId === skill.id)) {
          throw new Error('This skill has already been submitted.')
        }
        if (admin) {
          publishSkill(next, validateSkill(skill.name, skill.instructions), at, skill)
          break
        }
        const queue = next.skillCandidates ??= []
        // Review an independent snapshot. The original can be edited or deleted at any time.
        const id = crypto.randomUUID()
        queue.unshift({id, sourceId:skill.id, submittedBy:userId, submittedName:skill.name,
          name:skill.name, instructions:skill.instructions, createdAt:at, enabledFor:[], revision:0})
        for (const member of members) {
          if (member.id !== userId && isWorkspaceAdmin(current, member.id)) {
            notifySkill(next,member.id,userId,at,{action:'suggest',candidateId:id,sourceId:skill.id,name:skill.name})
          }
        }
        break
      }
      const {name, instructions} = validateSkill(command.name, command.instructions)
      const key = skillNameKey(name)
      if (next.skills.some(item => item.userId === userId && item !== skill && skillNameKey(item.name) === key)) {
        throw new Error('You already have a skill with this name.')
      }
      if (skill) Object.assign(skill, {name, instructions})
      else next.skills.push({id: crypto.randomUUID(), userId, name, instructions, createdAt:at})
      break
    }
    case 'createWorkspaceSkill':
    case 'editWorkspaceSkill':
    case 'deleteWorkspaceSkill':
    case 'returnSkillToReview':
    case 'declineSkill':
    case 'reviewSkill': {
      if (!admin || !canUseAgent(current, userId, now)) throw new Error('Workspace administrator access is required.')
      if (command.type === 'createWorkspaceSkill') {
        publishSkill(next, validateSkill(command.name, command.instructions), at)
        break
      }
      if (command.type === 'editWorkspaceSkill' || command.type === 'deleteWorkspaceSkill' || command.type === 'returnSkillToReview') {
        const shared = next.workspaceSkills ?? []
        const skill = shared.find(item => item.id === command.id)
        if (!skill || !isPromotedSkill(skill)) throw new Error('This promoted skill is no longer available.')
        if (!matchesSkillRevision(skill.revision ?? 0, command.revision)) {
          throw new Error('This workspace skill has changed. Reopen Skills to review the latest version.')
        }
        const {id, sourceId, createdAt} = skill
        const revision = command.revision + 1
        // Legacy promotions may have lost their author. Never substitute the
        // reviewer or copy a personal edit into the shared instructions.
        const submittedBy = skill.submittedBy ?? next.skills.find(item => item.id === sourceId)?.userId
        const submittedName = skill.submittedName ?? skill.name
        if (command.type === 'editWorkspaceSkill') {
          const {name, instructions} = validateSkill(command.name, command.instructions)
          checkWorkspaceName(next, name, skill)
          next.workspaceSkills = shared.map(item => item === skill
            ? {...skill, name, description:instructions, submittedBy, submittedName, revision} : item)
          break
        }
        if (command.type === 'returnSkillToReview') {
          const queue = next.skillCandidates ??= []
          if (queue.some(item => item.id === id || item.sourceId === sourceId)) throw new Error('This skill is already awaiting review.')
          queue.unshift({id, sourceId, submittedBy, submittedName, createdAt, revision,
            name:skill.name, instructions:skill.description, enabledFor:[]})
        }
        next.workspaceSkills = shared.filter(item => item !== skill)
        break
      }
      const candidate = next.skillCandidates?.find(item => item.id === command.id)
      if (!candidate || !matchesSkillRevision(candidate.revision, command.revision)) {
        throw new Error('This candidate has changed. Reopen Skills to review the latest version.')
      }
      const original = candidate.submittedName ?? candidate.name
      const source = {name:original,sourceId:candidate.sourceId}
      let decision:SkillEvent = {...source,action:'decline'}
      if (command.type === 'reviewSkill') {
        const {name, instructions} = validateSkill(command.name, command.instructions)
        if (!command.publish) {
          candidate.submittedName = original
          candidate.name = name
          candidate.instructions = instructions
          candidate.revision++
          candidate.enabledFor = candidate.enabledFor.filter(id => id !== userId)
          if (command.enabled) candidate.enabledFor.push(userId)
          break
        }
        publishSkill(next, {name, instructions}, at, candidate)
        decision = {...source,action:'promote',workspaceId:candidate.id,workspaceName:name}
      } else {
        // Keep the last saved review copy, never the submitter's later private edits.
        // A resubmission of the same source gets a different review ID.
        const {id, sourceId, submittedBy, name, instructions, createdAt} = candidate
        next.declinedSkills = [{id, sourceId, submittedBy, submittedName:original, name,
          description:instructions, createdAt, declinedAt:at}, ...(next.declinedSkills ?? [])]
      }
      next.skillCandidates = next.skillCandidates!.filter(item => item !== candidate)
      if (candidate.submittedBy && candidate.submittedBy !== userId) {
        notifySkill(next,candidate.submittedBy,userId,at,decision)
      }
      break
    }
    case 'chooseAgentModel': {
      if (current[modelSession] !== undefined) throw new Error('Hosted model selections are session-only.')
      if (command.provider === 'codename') {
        requirePermission(current, userId, 'codenameModel', now)
        // The built-in model is the default for users who can access it.
        delete next.agentModelChoices[userId]
        break
      }
      requirePermission(current, userId, 'workspaceModel', now)
      const model = availableModels(current.workspaceModel, current.users.find(u => u.id === userId))
      if (!model || command.provider !== modelProvider(command.model) || !model.models.includes(command.model)) {
        throw new Error('This model is no longer enabled. Choose another model.')
      }
      if (command.effort !== undefined) {
        if (!model.effortLevels.includes(command.effort)) throw new Error('This effort level is no longer enabled.')
        next.agentEffortChoices[userId] = command.effort
      }
      next.agentModelChoices[userId] = command.model
      break
    }
    case 'setWorkspaceModel': {
      if (current[modelSession] !== undefined) throw new Error('Hosted models are managed on the server.')
      if (!admin) throw new Error('Only Workspace admins can configure the workspace model.')
      const model = command.configuration === null ? null : normalizeWorkspaceModel(command.configuration)
      if (model && model.revision !== (current.workspaceModel?.revision ?? 0) + 1) {
        throw new Error('Settings changed. Review the current values and try again.')
      }
      next.workspaceModel = model
      break
    }
    case 'setWorkspaceAccent': {
      if (!admin) throw new Error('Only Workspace admins can change the workspace accent.')
      const accent = normalizeAccent(command.accent)
      if (!accent) throw new Error('Choose a valid workspace accent.')
      next.accent = accent
      break
    }
    case 'updateProfile': {
      const profile = next.users.find(user => user.id === userId)!
      if (command.phone !== undefined) {
        const error = profilePhoneError(command.phone)
        if (error) throw new Error(error)
        if (command.phone) profile.phone = command.phone
        else delete profile.phone
      }
      if (command.photo === null) delete profile.photo
      else if (command.photo !== undefined) {
        if (command.photo.length > 100000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(command.photo)) {
          throw new Error('Choose a valid profile photo.')
        }
        profile.photo = command.photo
      }
      break
    }
    case 'delegate':
    case 'editDelegation': {
      if (!admin) throw new Error('Only Workspace admins can delegate access.')
      if (command.type === 'editDelegation') {
        if (!delegation || delegation.id !== command.id) throw new Error('This delegation is no longer active.')
        if (delegation.revision !== command.revision) throw new Error('This delegation changed. Review the latest permissions and duration.')
      } else if (delegation) {
        throw new Error('End the current delegation first.')
      }
      const recipient = command.type === 'delegate' ? command.userId : delegation?.userId
      const target = members.find(user => user.id === recipient)
      if (!target || target.role === 'admin') throw new Error('Choose a current non-admin user.')
      const startsAt = delegation?.startsAt ?? now
      const expiresAt = startsAt + command.minutes * 60_000
      if (!Number.isSafeInteger(command.minutes) || command.minutes < 1 || !Number.isFinite(new Date(expiresAt).getTime())) {
        throw new Error('Enter a valid duration of at least one minute.')
      }
      if (expiresAt <= now) throw new Error('Choose a duration that ends in the future.')
      if (!Array.isArray(command.permissions) || !command.permissions.length) throw new Error('Select at least one temporary permission.')
      const saved = current.grants[target.id]!
      if (command.permissions.some(item => saved.includes(item))) throw new Error('This user already has one or more selected permissions.')
      const combined = validatePermissions(rolePermissions.admin, [...saved, ...command.permissions])
      const permissions = combined.filter(item => !saved.includes(item))
      checkAgentGrants(current, permissions, delegation?.permissions)
      if (delegation) {
        if (expiresAt === delegation.expiresAt && permissions.length === delegation.permissions.length &&
          permissions.every(item => delegation.permissions.includes(item))) return current
        next.delegation = { ...delegation, revision: delegation.revision + 1, expiresAt, permissions }
        notify(next, target.id, actor.name + ' updated your delegation. See Account → Profile for your permissions and end time.', at)
      } else {
        next.delegation = { id: crypto.randomUUID(), revision: 0, grantedBy: userId, userId: target.id, startsAt, expiresAt, permissions }
        notify(next, target.id, actor.name + ' granted you temporary permissions for ' + command.minutes + ' min. See Account → Profile for details.', at)
      }
      break
    }
    case 'endDelegation': {
      if (!admin) throw new Error('Only Workspace admins can end delegation.')
      if (!delegation || delegation.id !== command.id) throw new Error('This delegation is no longer active.')
      delete next.delegation
      notify(next, delegation.userId, actor.name + ' ended your delegated workspace access.', at)
      break
    }
    case 'request': {
      requirePermission(current, userId, 'request', now)
      const quote = quotes.find(row => row.id === command.quoteId)
      if (!quote) throw new Error('Select an available material quote.')
      if (!Number.isSafeInteger(command.quantity) || command.quantity < quote.minQty || command.quantity > 1_000_000) {
        throw new Error('Enter a whole quantity from ' + quote.minQty + ' to 1,000,000 lb.')
      }
      const id = 'REQ-' + (1041 + next.orders.length)
      next.orders.unshift({
        id, materialId: quote.materialId, supplierId: quote.supplierId, quantity: command.quantity,
        unitCents: quote.unitCents, leadDays: quote.leadDays, terms: quote.terms,
        requestedBy: userId, createdAt: at, note: shortText(command.note), status: 'pending',
        history: [{ status: 'pending', at, actorId: userId }],
      })
      notifyTeam(next, 'review', id + ' is ready for finance review.', at, {kind: 'review', orderId: id}, userId)
      break
    }
    case 'transition': {
      const isReview = command.status === 'approved' || command.status === 'declined'
      requirePermission(current, userId, isReview ? 'review' : 'fulfill', now)
      const order = next.orders.find(row => row.id === command.orderId)
      if (!order || !transitions[order.status].includes(command.status)) {
        throw new Error('The order has changed. Check its current status before continuing.')
      }
      if (isReview && userId === order.requestedBy) throw new Error('Another reviewer must decide this request.')
      const note = shortText(command.note ?? '')
      if (command.status === 'declined' && !note) throw new Error('Enter a reason for the requester.')
      order.status = command.status
      order.history.push({ status: command.status, at, actorId: userId, ...(note ? { note } : {}) })
      if (command.status === 'issued') order.poId = order.id.replace('REQ-', 'PO-')
      const message = (order.poId ?? order.id) + ' was ' + command.status + '.'
      const target = {kind: 'order', orderId: order.id} as const
      notify(next, order.requestedBy, message, at, target)
      if (command.status === 'issued' || command.status === 'received') {
        notifyTeam(next, 'review', message, at, target, order.requestedBy)
      }
      break
    }
    case 'prefer': {
      requirePermission(current, userId, 'request', now)
      if (!suppliers.some(row => row.id === command.supplierId)) throw new Error('Unknown supplier.')
      next.preferred = next.preferred.filter(id => id !== command.supplierId)
      if (command.preferred) next.preferred.push(command.supplierId)
      break
    }
    case 'removeRole': {
      requirePermission(current, userId, 'admin', now)
      const role = findRole(current, command.roleId)
      if (!role) throw new Error('Select an existing role.')
      if (role.id === 'admin') throw new Error('The Workspace admin role cannot be removed.')
      if (members.some(user => user.role === role.id)) {
        throw new Error('Reassign all users before removing this role.')
      }
      next.defaultRoles = next.defaultRoles.filter(item => item.id !== role.id)
      next.customRoles = next.customRoles.filter(item => item.id !== role.id)
      break
    }
    case 'addRole':
    case 'editRole': {
      requirePermission(current, userId, 'admin', now)
      const existing = command.type === 'editRole' ? findRole(next, command.roleId) : undefined
      if (command.type === 'editRole' && !existing) throw new Error('Select an existing role.')
      if (!admin && existing?.id === actor.role) throw new Error('You cannot edit your own role during delegation.')
      if (existing?.id === 'admin') throw new Error('The Workspace admin role cannot be edited.')
      const name = command.name.trim().replace(/\s+/g, ' ')
      if (!name || name.length > 60) throw new Error('Enter a role name of up to 60 characters.')
      if (workspaceRoles(current).some(role => role.id !== existing?.id && role.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('A role with this name already exists.')
      }
      const allowed = rolePermissions.admin.filter(item => item !== 'admin')
      const permissions = validatePermissions(allowed, command.permissions)
      if (existing) {
        existing.name = name
        existing.permissions = permissions
        updateMembers(next, existing, at)
      } else {
        next.customRoles.push({ id: `custom-${crypto.randomUUID()}`, name, permissions })
      }
      break
    }
    case 'addUser': {
      requirePermission(current, userId, 'admin', now)
      const name = command.name?.trim().replace(/\s+/g, ' ')
      if (!name || name.length > 100) throw new Error('Enter a full name of up to 100 characters.')
      const email = command.email.trim().toLowerCase()
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Enter a valid email address.')
      }
      if (members.some(user => user.email === email)) throw new Error('This email is already in the workspace.')
      const role = findRole(current, command.role)
      if (!role) throw new Error('Select a workspace role.')
      if (!admin && role.id === 'admin') throw new Error('Only Workspace admins can add an administrator.')
      const grants = validatePermissions(role.permissions, command.permissions, role.id === 'admin')
      if (role.id !== 'admin') checkAgentGrants(current, grants)
      const id = crypto.randomUUID()
      next.users.push({ id, name, email, role: role.id, title: role.name })
      next.grants[id] = grants
      break
    }
    case 'removeUser':
    case 'permissions': {
      requirePermission(current, userId, 'admin', now)
      const target = members.find(user => user.id === command.userId)
      if (!target) throw new Error('This user is no longer in the workspace.')
      if (!admin && (target.id === userId || target.role === 'admin')) {
        throw new Error('Delegated access cannot change your own account or a Workspace admin.')
      }
      if (command.type === 'removeUser') {
        if (target.id === delegation?.userId || target.id === delegation?.grantedBy) delete next.delegation
        if (target.id === userId) throw new Error('You cannot remove your own account.')
        delete next.grants[target.id]
        if (next.orgChart) next.orgChart = removeOrgMember(next.orgChart, target.id)
        delete next.agentModelChoices[target.id]
        delete next.agentEffortChoices[target.id]
        if (next.workspaceModel) delete next.workspaceModel.overrides[target.id]
        next.skills = next.skills.filter(skill => skill.userId !== target.id)
        next.agentChats = next.agentChats.filter(chat => chat.userId !== target.id)
        const removed = next.users.find(user => user.id === target.id)!
        delete removed.phone
        delete removed.photo
        break
      }
      if (target.role === 'admin') throw new Error('Workspace administrator access is fixed.')
      const role = findRole(current, command.role ?? target.role)
      if (!role || role.id === 'admin') throw new Error('Select a non-administrator role.')
      next.grants[target.id] = validatePermissions(role.permissions, command.permissions)
      checkAgentGrants(current, next.grants[target.id]!, current.grants[target.id])
      const updated = next.users.find(user => user.id === target.id)!
      updated.role = role.id
      updated.title = role.name
      notify(next, target.id, 'Your workspace permissions have been updated.', at)
      break
    }
    case 'financing': {
      requirePermission(current, userId, 'funding', now)
      const { lenders } = getFinance(current, userId, now)
      const lender = lenders.find(row => row.id === command.lenderId)
      if (!lender) throw new Error('Select an available facility.')
      const pendingCents = next.financing.filter(row => row.lenderId === lender.id)
        .reduce((sum, row) => sum + row.amountCents, 0)
      const available = lender.limitCents - lender.balanceCents - pendingCents
      if (!Number.isSafeInteger(command.amountCents) || command.amountCents < 1 || command.amountCents > available) {
        throw new Error('Choose a positive amount within the remaining facility availability.')
      }
      const purpose = shortText(command.purpose)
      if (!purpose) throw new Error('Describe the purpose of this request.')
      const id = 'FIN-' + (201 + next.financing.length)
      next.financing.unshift({ id, lenderId: lender.id, amountCents: command.amountCents, purpose,
        requestedBy: userId, createdAt: at, status: 'requested' })
      notifyTeam(next, 'funding', id + ' financing request was recorded in the demo.', at, {kind: 'financing', financingId: id})
      break
    }
  }
  pruneModelChoices(next, now)
  return next
}
