import { workspaceUsers } from './access.js'
import type { DemoState, OrgChartCommand, OrgChartNode } from './types.js'

function validCoordinate(value: number) {
  return Number.isFinite(value) && Math.abs(value) <= 1_000_000
}

// Tag each visited node with the start of its chain. Revisiting this chain
// is a cycle. Reaching another one ends the walk at an already checked path.
function brokenLink(nodes: ReadonlyMap<string, OrgChartNode>, start: OrgChartNode, visited = new Map<string, string>()) {
  let node = start
  while (node.parentId !== undefined && !visited.has(node.userId)) {
    visited.set(node.userId, start.userId)
    const parent = nodes.get(node.parentId)
    if (!parent || visited.get(parent.userId) === start.userId) return node
    node = parent
  }
  return undefined
}

// Keep valid placements if a saved connection or membership is stale.
export function restoreOrgChart(state: DemoState): OrgChartNode[] {
  if (!Array.isArray(state.orgChart) || !state.orgChart.length) return []
  const active = new Set(workspaceUsers(state).map(user => user.id))
  const nodes = new Map<string, OrgChartNode>()
  for (const row of state.orgChart) {
    if (!row || !validCoordinate(row.x) || !validCoordinate(row.y) || !active.delete(row.userId)) continue
    const {userId, x, y, parentId} = row
    const node: OrgChartNode = {userId, x, y}
    if (typeof parentId === 'string') node.parentId = parentId
    nodes.set(userId, node)
  }
  const visited = new Map<string, string>()
  for (const node of nodes.values()) {
    const broken = brokenLink(nodes, node, visited)
    if (broken) delete broken.parentId
  }
  return [...nodes.values()]
}

export function removeOrgMember(nodes: readonly OrgChartNode[], userId: string) {
  const remaining: OrgChartNode[] = []
  for (const node of nodes) {
    if (node.userId === userId) continue
    remaining.push(node.parentId === userId ? {userId:node.userId, x:node.x, y:node.y} : node)
  }
  return remaining
}

export function editOrgChart(nodes: readonly OrgChartNode[], command: OrgChartCommand) {
  const {userId} = command
  const current = nodes.find(node => node.userId === userId)
  if (command.type === 'placeOrgMember') {
    const {x, y} = command
    if (!validCoordinate(x) || !validCoordinate(y)) throw new Error('Choose a position within the org chart.')
    return current ? nodes.map(node => node === current ? {...node, x, y} : node) : [...nodes, {userId, x, y}]
  }
  if (!current) throw new Error('This member is no longer on the org chart.')
  if (command.type === 'removeOrgMember') return removeOrgMember(nodes, userId)

  const {parentId} = command
  const updated = {...current}
  if (parentId === null) {
    delete updated.parentId
  } else {
    const byId = new Map(nodes.map(node => [node.userId, node]))
    const parent = byId.get(parentId)
    if (!parent) throw new Error('Choose a manager on the org chart.')
    updated.parentId = parentId
    if (brokenLink(byId, updated)) throw new Error('Reporting lines cannot form a cycle.')
    // A drag can move an existing manager below their reports without changing the relationship.
    if (parentId !== current.parentId && parent.y >= current.y) {
      throw new Error('Place the manager above the other member before connecting them.')
    }
  }
  return nodes.map(node => node === current ? updated : node)
}
