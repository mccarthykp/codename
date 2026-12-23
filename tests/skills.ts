import type { Page } from '@playwright/test'
import { agentSeed } from './agentSeed'

export async function seedPromotedSkill(page: Page, name = 'Shift handoff') {
  const state = agentSeed()
  // Older saves could reuse an ID in Personal and Workspace.
  const id = 'shared "copy"'
  state.skills = [
    {id, userId:'admin', name:'Personal notes', instructions:'Unrelated instructions.'},
    {id:'source', userId:'ops', name:'Original shift', instructions:'Private instructions.'},
  ]
  const createdAt = new Date().toISOString()
  state.workspaceSkills = [{
    id, name, sourceId:'source', submittedBy:'ops', submittedName:'Original shift', revision:3,
    description:'Summarize the shift.', createdAt,
  }]
  state.notifications = [{id:'announcement',kind:'skills',senderId:'admin',userId:'ops',read:true,createdAt,
    message:'Original shift was promoted to the workspace as ' + name + '.',
    skill:{action:'promote',name:'Original shift',sourceId:'source',workspaceId:id,workspaceName:name}}]
  await page.addInitScript(data => {
    sessionStorage.setItem('forgeworks.session.user.v1', 'admin')
    const key = 'forgeworks.procurement.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data))
  }, {...state, version:3})
  return state
}
