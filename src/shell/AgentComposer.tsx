import { ArrowUp } from 'lucide-react'
import { memo, useId, useRef, useState, useSyncExternalStore } from 'react'
import { connectedWorkspaceModel, effortLabels, enabledEfforts, modelLabel, permissionSource, repository, type EffortLevel, type State } from '../core'
import { ChatInput } from './ChatInput'
import { SelectControl } from './SelectControl'

type Props = { state: State; userId: string; chatId?: string; pane?: boolean; mobile?: boolean; openSkills: () => void }

// An empty selection means codename. Workspace model IDs are always nonempty.
export const AgentComposer = memo(function AgentComposer({state, userId, chatId, pane, mobile = false, openSkills}: Props) {
  const note = useId()
  const drafts = useRef(new Map<string | undefined, DocumentFragment>())
  const [error, setError] = useState('')
  const choice = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().agentModelChoices[userId])
  const preference = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().agentEffortChoices[userId])
  const codename = permissionSource(state, userId, 'codenameModel')
  const workspace = permissionSource(state, userId, 'workspaceModel')
  const config = workspace ? connectedWorkspaceModel(state.workspaceModel) : null
  const selected = choice && config?.models.includes(choice) ? choice : codename ? '' : config?.models[0]
  const levels = selected && config ? enabledEfforts(config) : []
  const effort = preference && levels.includes(preference) ? preference : levels.includes('medium') ? 'medium' : levels[0]
  const delegated = pane && (codename === 'delegated' || workspace === 'delegated')

  async function select(model: string, effort?: EffortLevel) {
    setError('')
    try {
      if (!model) await repository.execute(userId, {type:'chooseAgentModel', provider:'codename'})
      else if (config) await repository.execute(userId, {type:'chooseAgentModel', provider:config.provider, model, effort})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your selection.')
    }
  }

  return <div className="agent-composer">
    <div className="composer-card" role="group" aria-label="Chat input">
      <ChatInput key={chatId} mobile={mobile} userId={userId} chatId={chatId} drafts={drafts.current} note={note}
        disabled={selected === undefined} openSkills={openSkills}/>
      <div className="composer-tools">
        <SelectControl aria-label="Agent model" value={selected ?? ''} disabled={selected === undefined}
          onChange={event => void select(event.target.value)}>
          {codename && <option value="">codename model</option>}
          {config?.models.map(id => <option key={id} value={id}>{modelLabel(config.provider, id)}</option>)}
          {selected === undefined && <option value="">No models available</option>}
        </SelectControl>
        {selected && effort && <SelectControl aria-label="Effort level" value={effort}
          onChange={event => void select(selected, event.target.value as EffortLevel)}>
          {levels.map(level => <option key={level} value={level}>{effortLabels[level]}</option>)}
        </SelectControl>}
        <button type="button" className="icon-button" aria-label="Send message" aria-describedby={note} disabled>
          <ArrowUp aria-hidden="true"/>
        </button>
      </div>
    </div>
    <small id={note}>
      {delegated && <span>Delegated access · </span>}
      {selected === undefined ? 'No workspace provider configured.' : 'Sending is disabled in this demo.'}
    </small>
    {error && <small role="alert">{error}</small>}
  </div>
})
