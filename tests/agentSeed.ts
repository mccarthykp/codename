import type { Page } from '@playwright/test'
import { defaultModelSettings } from '../apps/web/src/core/agent'
import { createSeed } from '../apps/web/src/core/seed'

// Agent scenarios represent a workspace whose admin has opted in and
// explicitly granted the two demo employees access to the built-in model.
export function agentSeed() {
  const state = createSeed()
  state.workspaceModel = {...defaultModelSettings(), enabled:true}
  for (const id of ['ops', 'finance']) state.grants[id]!.push('codenameModel')
  return state
}

export async function useAgent(page: Page) {
  await page.addInitScript(state => {
    const key = 'forgeworks.procurement.v1'
    if (!location.pathname.endsWith('/dashboard.html')) return
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(state))
  }, agentSeed())
}
