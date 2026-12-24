import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../design/controls'
import { modelLabel, type State } from '../../core'
import { UserAvatar } from '../../shell/UserAvatar'
import { hostModels } from './modelClient'
import type { ModelSettings } from '../../core/modelResponses'
import { modelCost, formatAllowance } from '../../shell/money'

type Records = ModelSettings['usage']
function totals(records:Records) {
  return records.reduce((sum,row) => ({
    requests:sum.requests+row.requests,tokens:sum.tokens+row.tokens,
    used:sum.used+row.usedNanoUsd,held:sum.held+row.reservedNanoUsd,
  }),{requests:0,tokens:0,used:0,held:0})
}

function UsageTable({column,groups,label}:{column:string; groups:Map<string,Records>; label:(key:string,rows:Records)=>ReactNode}) {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [scrollable,setScrollable] = useState(false)
  useLayoutEffect(() => {
    const node = ref.current!
    const observer = new ResizeObserver(() => setScrollable(node.scrollWidth > node.clientWidth))
    observer.observe(node)
    if (node.firstElementChild) observer.observe(node.firstElementChild)
    return () => observer.disconnect()
  }, [groups.size])
  return <section className="ui-settings-group">
    <h3 id={id}>Usage by {column.toLowerCase()}</h3>
    <div className="settings-card usage-members" ref={ref} tabIndex={scrollable ? 0 : undefined}
      role={scrollable ? 'region' : undefined} aria-labelledby={scrollable ? id : undefined}>
      {!groups.size ? <p>No model usage this month.</p> :
        <table aria-labelledby={id}>
          <thead><tr>{[column,'Spent','Reserved','Requests','Tokens'].map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody>{Array.from(groups,([key,rows]) => {
            const sum = totals(rows)
            return <tr key={key}>
              <th scope="row">{label(key,rows)}</th>
              <td>{modelCost(sum.used)}</td><td>{modelCost(sum.held)}</td><td>{sum.requests}</td><td>{sum.tokens}</td>
            </tr>
          })}</tbody>
        </table>}
    </div>
  </section>
}

export function AgentUsage({state, model, refresh}: {state:State; model:ModelSettings; refresh:()=>void}) {
  const total = totals(model.usage)
  const members = new Map(model.seats.map(s => [s.id,s]))
  const users = new Map(state.users.map(u => [u.id,u]))
  const byUser = new Map<string,Records>(model.seats.map(s => [s.id,[]]))
  const byModel = new Map<string,Records>()
  for (const row of model.usage) {
    if (!byUser.has(row.user)) byUser.set(row.user,[])
    if (!byModel.has(row.model)) byModel.set(row.model,[])
    byUser.get(row.user)!.push(row)
    byModel.get(row.model)!.push(row)
  }
  return <div className="agent-usage">
    <div className="usage-summary">
      <div><strong>{model.period} · UTC</strong><small>{hostModels ? 'Current billing period' : 'Demo · No billable requests'}</small></div>
      {hostModels && <Button onClick={refresh}>Refresh</Button>}
    </div>
    <dl className="settings-card model-row usage-totals">
      <div><dt>Spent</dt><dd>{modelCost(total.used)}</dd></div>
      <div><dt>Reserved</dt><dd>{modelCost(total.held)}</dd></div>
      <div><dt>Workspace cap</dt><dd className="money">{formatAllowance(model.workspaceMicroUsd)}</dd></div>
    </dl>
    <UsageTable column="User" groups={byUser} label={(id,rows) => {
      const member = members.get(id)
      const user = !hostModels && users.get(id)
      return <>
        <div className="usage-person">
          {user && <UserAvatar user={user}/>}
          <span>{member?.name ?? 'Former member'}<small>{member?.title}</small></span>
        </div>
        {rows.map(r => <small className="usage-model" key={r.model}>{modelLabel(r.model)} · {modelCost(r.usedNanoUsd)}</small>)}
      </>
    }}/>
    <UsageTable column="Model" groups={byModel} label={modelLabel}/>
  </div>
}
