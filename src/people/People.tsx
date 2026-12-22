import { useState } from 'react'
import { BriefcaseBusiness, Building2, Clock3, UserRoundPlus, type LucideIcon } from 'lucide-react'
import { getPeople, type State, type User } from '../core'
import { fold } from '../core/search'
import { Card, CountBadge, DataTable, PageHeader, SearchField, StatusBadge } from '../design'
import { AccessMessage } from '../management/shared'
import { AvatarContent } from '../shell/UserAvatar'
import { compareNames } from '../shell/compareNames'

type Member = Pick<User, 'id' | 'name' | 'role' | 'title' | 'photo' | 'email'>

function MemberName({member}: {member: Member}) {
  return <span className="flex min-w-0 items-center gap-icon-gap">
    <span className={'avatar avatar-' + member.role} aria-hidden="true"><AvatarContent user={member}/></span>
    <span className="min-w-0">
      <strong>{member.name}</strong>
      {member.email && member.email !== member.name && <small className="block text-muted">{member.email}</small>}
    </span>
  </span>
}

function OrgChart({members, workspace}: {members: Member[]; workspace: string}) {
  const roles = new Map<User['role'], {name: string; members: Member[]}>()
  for (const member of [...members].sort(compareNames)) {
    const group = roles.get(member.role) ?? {name: member.title, members: []}
    group.members.push(member)
    roles.set(member.role, group)
  }
  return <div className="people-chart">
    <Card as="header" className="flex items-center gap-icon-gap p-panel-inset">
      <Building2 className="size-icon-size shrink-0 text-muted" aria-hidden="true"/>
      <h2 className="m-0 text-panel-title">{workspace}</h2>
    </Card>
    <ul aria-label="Workspace roles">
      {[...roles.values()].sort(compareNames).map(group =>
        <li key={group.name}>
          <Card className="grid min-w-0 gap-grid-gap p-panel-inset">
            <h3 className="m-0 flex items-center gap-icon-gap text-interface">
              <span>{group.name}</span>
              <CountBadge className="bg-subtle text-muted" value={group.members.length}/>
            </h3>
            <ul className="grid gap-item-gap">
              {group.members.map(member => <li key={member.id}><MemberName member={member}/></li>)}
            </ul>
          </Card>
        </li>)}
    </ul>
  </div>
}

function Employees({members}: {members: Member[]}) {
  const [search, setSearch] = useState('')
  const query = fold(search)
  const rows = members.filter(member => [member.name, member.title, member.email]
    .some(field => field && fold(field).includes(query))).sort(compareNames)
  return <Card>
    <div className="p-panel-inset">
      <SearchField className="w-full" aria-label="Search employees" placeholder="Search"
        value={search} onValueChange={setSearch}/>
    </div>
    <DataTable label="Employees" className="ui-table-stack" rows={rows} rowId={member => member.id}
      empty={query ? 'No employees match this search.' : 'No active workspace members.'}
      columns={[
        {heading: 'Name', compactLabel: 'Name', cell: member => <MemberName member={member}/>},
        {heading: 'Workspace role', compactLabel: 'Role', cell: member => member.title},
      ]}/>
  </Card>
}

function Empty({icon: Icon, message}: {icon: LucideIcon; message: string}) {
  return <Card className="flex items-center gap-icon-gap p-panel-inset text-muted">
    <Icon className="size-icon-size shrink-0" aria-hidden="true"/>
    <p className="m-0" role="status">{message}</p>
  </Card>
}

export function People({state, userId, path, workspace}: {
  state: State; userId: string; path: string; workspace: string
}) {
  const data = getPeople(state, userId, path)
  if (!data) return <AccessMessage/>
  return <div className="shell-page">
    <PageHeader title={data.title} description={
      data.path === 'org-chart' ? 'Workspace members grouped by role.' :
      data.path === 'employees' ? 'Find workspace members by name, role or email.' : undefined
    }/>
    {data.path === 'org-chart' && <OrgChart members={data.members} workspace={workspace}/>}
    {data.path === 'employees' && <Employees members={data.members}/>}
    {data.path === 'onboarding' && <Empty icon={UserRoundPlus} message="No onboarding plans yet."/>}
    {data.path === 'hiring' && <Empty icon={BriefcaseBusiness} message="No open positions or applications."/>}
    {data.path === 'time-tracking' && (data.records.length ?
      <Card className="people-time">
        <DataTable label="Recorded clock status" className="ui-table-stack" rows={data.records.sort(compareNames)} rowId={item => item.id}
          columns={[
            {heading: 'Name', compactLabel: 'Name', cell: item => item.name},
            {heading: 'Clock status', compactLabel: 'Status', cell: item => <StatusBadge tone={item.clockedIn ? 'success' : 'neutral'}>
              {item.clockedIn ? 'Clocked in' : 'Clocked out'}
            </StatusBadge>},
          ]}/>
      </Card> :
      <Empty icon={Clock3} message="No clock activity recorded."/>)}
  </div>
}
