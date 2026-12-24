import { newId } from '../../core/ids'
import { IconButton } from '../../design/controls'
import { ArrowUp } from 'lucide-react'
import { memo, useCallback, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { availableModels, modelProvider, modelSession, permissionSource, repository, availableSkills, type AgentChat, type EffortLevel, type State } from '../../core'
import { AgentConversation } from './AgentConversation'
import { ChatInput } from './ChatInput'
import { useChatViewport } from '../../shell/useChatViewport'
import { hostModels } from './modelClient'
import { AgentPicker } from './AgentPicker'
import { AttachmentPicker, useAttachmentDrop } from '../../shell/AttachmentPicker'
import { DraftAttachment } from '../../shell/DraftAttachment'

type Attachment = {id: string; file: File}

type Props = {
  state: State
  userId: string
  chat?: AgentChat
  pane?: boolean
  mobile?: boolean
  openSkills: () => void
}

// An empty selection means codename. Workspace model IDs are always nonempty.
export const AgentComposer = memo(function AgentComposer({state, userId, chat, pane, mobile = false, openSkills}: Props) {
  const note = useId()
  const chatId = chat?.id
  const card = useRef<HTMLFormElement>(null)
  const skills = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().skills)
  const workspaceSkills = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().workspaceSkills)
  const skillCandidates = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().skillCandidates)
  const choices = useMemo(() => availableSkills({...state, skills, workspaceSkills, skillCandidates}, userId),
    [state, userId, skills, workspaceSkills, skillCandidates])
  const drafts = useRef(new Map<string | undefined, DocumentFragment>())
  const [files, setFiles] = useState(() => new Map<string | undefined, Attachment[]>())
  const attachments = files.get(chatId) ?? []
  const [error, setError] = useState('')
  const localChoice = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().agentModelChoices[userId])
  const localEffort = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().agentEffortChoices[userId])
  const codename = permissionSource(state, userId, 'codenameModel')
  const workspace = permissionSource(state, userId, 'workspaceModel')
  const config = !workspace ? null : hostModels ? state[modelSession]?.menu ?? null :
    availableModels(state.workspaceModel, state.users.find(user => user.id === userId))
  const [remoteChoice, setRemoteChoice] = useState<{userId:string; model:string; effort?:EffortLevel}>()
  const current = remoteChoice?.userId === userId ? remoteChoice : undefined
  const choice = hostModels ? current?.model : localChoice
  const preference = hostModels ? current?.effort : localEffort
  const selected = choice && config?.models.includes(choice) ? choice : codename ? '' : config?.models[0]
  const levels = selected && config ? config.effortLevels : []
  const effort = preference && levels.includes(preference) ? preference : levels.includes('medium') ? 'medium' : levels[0]
  const delegated = pane && (codename === 'delegated' || workspace === 'delegated')

  const canAttach = selected !== undefined
  // Explicit stops include buttons in WebKit's desktop Tab order.
  const toolTabIndex = mobile ? undefined : 0

  const updateFiles = useCallback((change: (draft: Attachment[]) => Attachment[]) => {
    setFiles(before => {
      const items = change(before.get(chatId) ?? [])
      const next = new Map(before)
      if (items.length) next.set(chatId, items)
      else next.delete(chatId)
      return next
    })
  }, [chatId])

  const addFiles = useCallback((items: File[]) => {
    if (!canAttach || !items.length) return
    const added = items.map(file => ({id:newId(), file}))
    updateFiles(draft => [...draft, ...added])
  }, [canAttach, updateFiles])

  useChatViewport(card, mobile)

  useAttachmentDrop(card, pane ? '#agent-panel' : '.work-body', {addFiles, disabled:!canAttach})

  async function select(model: string, effort?: EffortLevel) {
    setError('')
    try {
      if (hostModels) setRemoteChoice({userId,model,effort:effort ?? preference})
      else if (!model) await repository.execute(userId, {type:'chooseAgentModel', provider:'codename'})
      else if (config) await repository.execute(userId, {type:'chooseAgentModel', provider:modelProvider(model)!, model, effort})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your selection.')
    }
  }

  return <>
    {chat && <AgentConversation key={chat.id} chat={chat}/>}
    <div className="agent-composer">
      {!pane && <span className="composer-mark" aria-hidden="true"/>}
      <form ref={card} className="composer-card" aria-label="Chat input" onSubmit={event => event.preventDefault()}>
        {attachments.length > 0 && <div className="draft-files overlay-scroll" role="group" aria-label="Attachments">
          {attachments.map(({id, file}) => <DraftAttachment key={id} file={file}
            remove={() => updateFiles(draft => draft.filter(item => item.id !== id))}/>)}
        </div>}
        <ChatInput key={chatId} mobile={mobile} userId={userId} chatId={chatId} drafts={drafts.current} note={note}
          skills={choices} addFiles={addFiles} disabled={selected === undefined} openSkills={openSkills}/>
        <div className="composer-tools">
          <AttachmentPicker tabIndex={toolTabIndex} addFiles={addFiles} disabled={!canAttach}/>
          <AgentPicker tabIndex={toolTabIndex} codename={!!codename} config={config} selected={selected} levels={levels}
            effort={effort} select={select}/>
          <IconButton icon={ArrowUp} type="submit" className="composer-send" label="Send message" aria-describedby={note}
            tabIndex={toolTabIndex} disabled/>
        </div>
      </form>
      <small id={note} className={selected !== undefined && !delegated ? 'sr-only' : undefined}>
        {delegated && <span>Delegated access · </span>}
        {selected === undefined ? 'No workspace provider configured.' : 'Agent sending is unavailable.'}
      </small>
      {error && <small role="alert">{error}</small>}
    </div>
  </>
})
