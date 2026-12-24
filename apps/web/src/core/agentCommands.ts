import { canUseAgent, isWorkspaceAdmin, requirePermission } from './access.js'
import { availableModels, modelProvider, normalizeWorkspaceModel } from './agent.js'
import { newId } from './ids.js'
import { notify } from './notify.js'
import { isBuiltInSkill, isPromotedSkill, skillNameKey, skillNoticeParts, workspaceSkills } from './skills.js'
import { modelSession, skillLimits } from './types.js'
import type { AgentCommand, AgentSkill, DemoState, SkillCandidate, SkillEvent, User, WorkspaceSkill } from './types.js'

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
  const copy = {
    id:reviewed ? source.id : newId(), name:skill.name, description:skill.instructions,
    createdAt:reviewed ? source.createdAt : at,
  }
  // Direct workspace creation has no submission. A personal promotion, including
  // an admin's own, keeps its decision even after the live copy is removed.
  const submission = source && {
    sourceId:reviewed ? source.sourceId : source.id,
    submittedBy:reviewed ? source.submittedBy : source.userId,
    submittedName:reviewed ? source.submittedName ?? source.name : source.name,
  }
  if (submission) {
    state.skillSubmissions = [{...copy, ...submission, decision:'promoted', decidedAt:at}, ...(state.skillSubmissions ?? [])]
  }
  state.workspaceSkills = [...(state.workspaceSkills ?? []), {
    ...copy, ...submission, revision:reviewed ? source.revision + 1 : 0,
  }]
}

function notifySkill(state:DemoState, userId:string, senderId:string, at:string, skill:SkillEvent) {
  const text = skillNoticeParts(skill).map(part => part.text).join('')
  notify(state,userId,text,at,{kind:'skills',senderId,skill})
}

// Run inside the repository transaction, after validating the current actor.
// The caller publishes the copied snapshot only if this handler succeeds.
export function applyAgentCommand(current: DemoState, next: DemoState, command: AgentCommand,
  userId: string, members: User[], admin: boolean, now: number, at: string) {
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
        if (next.skillCandidates?.some(item => item.sourceId === skill.id) ||
            next.skillSubmissions?.some(item => item.sourceId === skill.id) ||
            next.workspaceSkills?.some(item => item.sourceId === skill.id)) {
          throw new Error('This skill has already been submitted.')
        }
        if (admin) {
          publishSkill(next, validateSkill(skill.name, skill.instructions), at, skill)
          break
        }
        const queue = next.skillCandidates ??= []
        // Review an independent snapshot. The original can be edited or deleted at any time.
        const id = newId()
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
      else next.skills.push({id: newId(), userId, name, instructions, createdAt:at})
      break
    }
    case 'createWorkspaceSkill':
    case 'editWorkspaceSkill':
    case 'deleteWorkspaceSkill':
    case 'declineSkill':
    case 'reviewSkill': {
      if (!admin || !canUseAgent(current, userId, now)) throw new Error('Workspace administrator access is required.')
      if (command.type === 'createWorkspaceSkill') {
        publishSkill(next, validateSkill(command.name, command.instructions), at)
        break
      }
      if (command.type === 'editWorkspaceSkill' || command.type === 'deleteWorkspaceSkill') {
        const shared = next.workspaceSkills ?? []
        const skill = shared.find(item => item.id === command.id)
        if (!skill || !isPromotedSkill(skill)) throw new Error('This promoted skill is no longer available.')
        if (!matchesSkillRevision(skill.revision ?? 0, command.revision)) {
          throw new Error('This workspace skill has changed. Reopen Skills to review the latest version.')
        }
        if (command.type === 'editWorkspaceSkill') {
          const {name, instructions} = validateSkill(command.name, command.instructions)
          checkWorkspaceName(next, name, skill)
          next.workspaceSkills = shared.map(item => item === skill
            ? {...skill, name, description:instructions, revision:command.revision + 1} : item)
        } else {
          next.workspaceSkills = shared.filter(item => item !== skill)
        }
        break
      }
      const candidate = next.skillCandidates?.find(item => item.id === command.id)
      if (!candidate || !matchesSkillRevision(candidate.revision, command.revision) ||
          next.skillSubmissions?.some(item => item.sourceId === candidate.sourceId || item.id === candidate.id)) {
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
        const {id, sourceId, submittedBy, name, instructions, createdAt} = candidate
        next.skillSubmissions = [{id, sourceId, submittedBy, submittedName:original, name,
          description:instructions, createdAt, decision:'declined', decidedAt:at}, ...(next.skillSubmissions ?? [])]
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
    default:
      throw new Error('Unknown workspace command.')
  }
}
