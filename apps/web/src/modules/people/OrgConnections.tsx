import { memo } from 'react'
import type { OrgChartNode } from '../../core'

type Port = Pick<OrgChartNode, 'userId' | 'x' | 'y'> & {side: 'top' | 'bottom'}

function port(node: OrgChartNode, side: Port['side'], height: number): Port {
  return {userId: node.userId, x: node.x, y: node.y + (side === 'top' ? -height : height) / 2, side}
}

function branches(start: Port, ends: Port[], width: number, height: number) {
  if (ends.length === 1 && ends[0].x === start.x) return `M ${start.x} ${start.y} V ${ends[0].y}`

  const direction = start.side === 'bottom' ? 1 : -1
  // Split halfway to the nearest facing edge. Route above a shared row
  // even when one of the pills sits slightly higher than its neighbors.
  let nearest = Infinity, outside = 0, sharedRow = false
  const columns = new Map<string, Port[]>()
  for (const end of ends) {
    const distance = (end.y - start.y) * direction
    if (end.side === start.side) {
      sharedRow = true
      outside = Math.max(outside, distance)
    } else nearest = Math.min(nearest, distance)
    const key = end.side + end.x
    const column = columns.get(key)
    if (column) column.push(end)
    else columns.set(key, [end])
  }
  const reach = sharedRow ? Math.min(outside + 32, (nearest + outside) / 2, nearest) : nearest / 2
  const rail = start.y + direction * reach
  const radius = Math.min(16, reach / 2)
  let path = ''

  // Stacked reports share a bypass beside the column. Only the last
  // report turns the bypass. Earlier reports branch off it at right angles.
  const targets = [start]
  for (const column of columns.values()) {
    if (column.length > 1) column.sort((a, b) => Math.abs(a.y - rail) - Math.abs(b.y - rail))
    targets.push(column[0])
    for (let i = 1; i < column.length; i++) {
      const end = column[i]
      const sign = end.x < start.x ? -1 : 1
      const x = end.x + sign * (width / 2 + 12)
      const gap = Math.abs(end.y - column[i - 1].y) - height
      const bend = Math.max(0, Math.min(12, gap / 4))
      const turn = end.side === 'top' ? bend : -bend
      const y = end.y - 2 * turn
      if (i === column.length - 1) {
        targets.push({...end, x, y: y - turn})
        path += `M ${x} ${y - turn} Q ${x} ${y} ${x - sign * bend} ${y} `
      } else path += `M ${x} ${y} `
      path += `H ${end.x + sign * bend} Q ${end.x} ${y} ${end.x} ${y + turn} V ${end.y} `
    }
  }

  // The manager is a stem just like each report. Only the two outside
  // stems can be elbows. Interior and aligned stems meet the rail squarely.
  targets.sort((a, b) => a.x - b.x)
  const last = targets.length - 1
  let left = targets[0].x, right = targets[last].x
  for (let i = 0; i <= last; i++) {
    const {x, y} = targets[i]
    const inward = i === 0 ? 1 : i === last ? -1 : 0
    const bend = inward && Math.min(radius, Math.abs(targets[i + inward].x - x) / 2, Math.abs(y - rail))
    path += `M ${x} ${y} V ${rail + Math.sign(y - rail) * bend} `
    if (bend) {
      const join = x + inward * bend
      path += `Q ${x} ${rail} ${join} ${rail} `
      if (i === 0) left = join
      else right = join
    }
  }
  if (left < right) path += `M ${left} ${rail} H ${right}`
  return path
}

const layer = {position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none'} as const

export const OrgConnections = memo(function OrgConnections({nodes, width, height}: {
  nodes: readonly OrgChartNode[]
  width: number
  height: number
}) {
  if (!width || !height || nodes.length < 2) return null
  const byId = new Map<string, OrgChartNode>()
  for (const node of nodes) byId.set(node.userId, node)
  const groups = new Map<string, {start: Port; ends: Port[]}>()
  const dots = new Map<string, Port>()
  for (const node of nodes) {
    const parent = node.parentId && byId.get(node.parentId)
    if (!parent) continue
    const dy = node.y - parent.y
    const dx = Math.abs(node.x - parent.x)
    if (Math.abs(dy) < height && dx < width) continue
    // When there is no room between the pills, use the same edge on both.
    const beside = Math.abs(dy) < height + 8 && dx >= width
    const side = beside || dy < 0 ? 'top' : 'bottom'
    const key = side + parent.userId
    let group = groups.get(key)
    if (!group) {
      const start = port(parent, side, height)
      group = {start, ends: []}
      groups.set(key, group)
      dots.set(key, start)
    }
    const end = port(node, beside || dy >= 0 ? 'top' : 'bottom', height)
    group.ends.push(end)
    dots.set(end.side + end.userId, end)
  }
  if (!groups.size) return null

  return <>
    <svg className="org-connections" aria-hidden="true" width="1" height="1" style={{...layer, zIndex: 0}}
      fill="none" stroke="var(--indicator)" strokeWidth="2" strokeLinecap="round">
      {Array.from(groups, ([key, {start, ends}]) =>
        <path key={key} data-parent-id={start.userId} data-side={start.side} d={branches(start, ends, width, height)}/>)}
    </svg>
    <svg className="org-dots" aria-hidden="true" width="1" height="1" style={{...layer, zIndex: 2}}
      fill="var(--indicator)">
      {Array.from(dots, ([key, dot]) =>
        <circle key={key} data-user-id={dot.userId} data-side={dot.side} cx={dot.x} cy={dot.y} r="4"/>)}
    </svg>
  </>
})
