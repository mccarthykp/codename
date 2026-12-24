import { lazy, Suspense, useState, useSyncExternalStore } from 'react'
import { BriefcaseBusiness, Clock3, UserRoundPlus, type LucideIcon } from 'lucide-react'
import { getPeople, repository, type State, type User } from '../../core'
import { fold } from '../../core/search'
import { Card, DataTable, PageHeader, SearchField, StatusBadge } from '../../design'
import { AccessMessage } from '../../management/shared'
import { AvatarContent } from '../../shell/UserAvatar'
import { compareNames } from '../../shell/compareNames'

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

const OrgChart = lazy(() => import('./OrgChart'))
const readChart = () => repository.getSnapshot().orgChart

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

export function People({state, userId, path, mobile}: {
  state: State; userId: string; path: string; mobile: boolean
}) {
  const orgChart = useSyncExternalStore(repository.subscribe, readChart)
  const data = getPeople({...state, orgChart}, userId, path)
  if (!data) return <AccessMessage/>
  if (data.path === 'org-chart') {
    const editable = data.canEdit && !mobile
    return <Suspense fallback={null}>
      <OrgChart key={mobile ? 'mobile' : editable ? 'editor' : 'viewer'} userId={userId} editable={editable} mobile={mobile}
        members={data.members} nodes={data.nodes}/>
    </Suspense>
  }
  return <div className="shell-page">
    <PageHeader title={data.title} description={
      data.path === 'employees' ? 'Find workspace members by name, role or email.' : undefined
    }/>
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
