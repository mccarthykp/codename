import { can, workspaceUsers } from './access.js'
import { peopleViews, type DemoState, type OrgChartNode, type User } from './types.js'

const emptyChart: readonly OrgChartNode[] = []

function directoryEntry({id, name, role, title, photo}: User) {
  return {id, name, role, title, photo}
}

// Resolve the grant from the requested view, then project just its fields.
// Historical users remain in state.users for attribution on other records.
export function getPeople(state: DemoState, userId: string, path: string, now = Date.now()) {
  const view = peopleViews.find(item => item.path === path)
  if (!view || !can(state, userId, view.permission, now)) return null
  switch (view.path) {
    case 'org-chart':
      return {...view, members: workspaceUsers(state).map(directoryEntry), nodes: state.orgChart ?? emptyChart,
        canEdit: can(state, userId, 'people.org-chart.edit', now)}
    case 'employees':
      return {...view, members: workspaceUsers(state).map(user => ({...directoryEntry(user), email: user.email}))}
    case 'time-tracking':
      // Presence also reflects open browser sessions. Only explicit clock states count.
      return {...view, records: workspaceUsers(state).flatMap(({id, name, clockedIn}) =>
        typeof clockedIn === 'boolean' ? [{id, name, clockedIn}] : [])}
    case 'onboarding':
    case 'hiring':
      // Creating a demo account is neither a job application nor an onboarding plan.
      return view
  }
}
