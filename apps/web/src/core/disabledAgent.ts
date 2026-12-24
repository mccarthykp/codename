import type { WorkspaceModel } from './types.js'

// Treat existing demo settings and selections as opaque while Agent is
// disabled. The full profile revalidates both on its next load.
export const normalizeWorkspaceModel = (saved: WorkspaceModel) => saved
export const pruneModelChoices = () => undefined

export function applyAgentCommand(): never {
  throw new Error('Unknown workspace command.')
}
