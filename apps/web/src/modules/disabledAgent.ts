// No module registration, hooks, model requests or Relay skill UI.
// Keep these exports synchronous so the shell and its lazy panels share
// the same hook order for the lifetime of a given build.
export const agentModule = null
export const agentSections = []
export const hostModels = false
const empty = () => null
export const AgentButton = empty
export const AgentPanel = empty
export const AgentToolbar = empty
export const AgentComposer = empty
export const AgentLabel = empty
export const RelaySkillNotice = empty
export const useModelSession = empty
export const useSidebarSelection = empty
export const useAgentHistory = () => ({active: null})
export const useAgentSettings = () => ({
  visible: () => true,
  detail: null,
  lostAccess: false,
  reset: empty,
  render: empty,
})
