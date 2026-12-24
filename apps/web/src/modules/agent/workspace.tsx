import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { X } from 'lucide-react'
import { IconButton } from '../../design/controls'
import { can, modelPermissions, type State } from '../../core'
import type { WorkspaceModule } from '../../shell/modules'
import { AgentComposer } from './AgentComposer'
import { AgentIcon } from './AgentIcon'
import { AgentLabel } from './AgentLabel'
import { useAgentTabs } from './AgentTabs'

export { AgentComposer, AgentLabel }
export { AgentToolbar } from './AgentTabs'
export { useSidebarSelection } from './useSidebarSelection'
export { useModelSession } from './modelMenu'
export { hostModels } from './modelClient'

export const agentModule: WorkspaceModule = {
  path: 'agent', feature: 'agent', title: 'Agent', group: null, icon: AgentIcon, anyOf: modelPermissions,
}

export function useAgentHistory(state: State, userId: string, agentAccess: boolean) {
  const history = useMemo(() => {
    if (!agentAccess || !state.agentChats.length) return
    const allowed = modelPermissions.filter(permission => can(state, userId, permission))
    return state.agentChats.filter(chat => chat.userId === userId && allowed.includes(chat.permission ?? 'codenameModel'))
  }, [agentAccess, state, userId])
  return useAgentTabs(userId, history)
}

export const AgentPanel = memo(function AgentPanel({state, userId, open, close, openSkills}: {
  openSkills: () => void
  state: State
  userId: string
  open: boolean
  close: () => void
}) {
  const ref = useRef<HTMLElement>(null)
  // Don't mount the extra editor on every desktop route. Once opened, keep
  // the draft, selection and native undo history across pane toggles.
  const [started, setStarted] = useState(open)
  useLayoutEffect(() => { ref.current?.toggleAttribute('inert', !open) }, [open])
  useEffect(() => { if (open) setStarted(true) }, [open])
  return <aside id="agent-panel" className="side-pane agent-panel" aria-label="Agent" ref={ref}>
    <header>
      <h2>New chat</h2>
      <IconButton icon={X} className="ml-auto" label="Close Agent" onClick={close}/>
    </header>
    <div className="overlay-scroll">
      {(open || started) && <AgentComposer state={state} userId={userId} pane openSkills={openSkills} />}
    </div>
  </aside>
})

export const AgentButton = memo(function AgentButton({agentButton, agentOpen, shortcut, toggle}: {
  agentButton: RefObject<HTMLButtonElement>
  agentOpen: boolean
  shortcut?: string
  toggle: () => void
}) {
  return <button ref={agentButton} type="button" className="agent-button" aria-keyshortcuts={shortcut} aria-controls="agent-panel"
    data-tooltip="left" data-tooltip-label={agentOpen ? 'Close Agent' : 'New chat'}
    aria-expanded={agentOpen} onClick={toggle}>
    <AgentIcon aria-hidden="true"/><AgentLabel/>
  </button>
})
