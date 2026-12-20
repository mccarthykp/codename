import { Cpu } from 'lucide-react'
import { modelProviders, workspaceUsers, type State, type WorkspaceModel } from '../core'
import { compareNames } from '../shell/compareNames'
import { UserAvatar } from '../shell/UserAvatar'

// Drafts and setup events never count as model usage. Replace this with
// provider metering when the workspace service is available.
const emptyUsage = {requests: 0, tokens: 0}

export function AgentUsage({state, model}: {state: State; model: WorkspaceModel}) {
  const members = workspaceUsers(state).sort(compareNames)
  const count = model.models.length
  return <div className="agent-usage">
    <p className="agent-settings-description">Usage tracking isn’t connected yet. All counts are zero.</p>
    <section className="ui-settings-group">
      <h3>Plan usage</h3>
      <div className="settings-card">
        <div className="setting-toggle-row usage-provider">
          <span className="session-device"><Cpu size={16} aria-hidden="true"/></span>
          <div>
            <strong>{modelProviders[model.provider]}</strong>
            <small>{count} {count === 1 ? 'model' : 'models'} enabled</small>
          </div>
        </div>
        <dl>
          <div><dt>Requests</dt><dd>{emptyUsage.requests}</dd></div>
          <div><dt>Tokens</dt><dd>{emptyUsage.tokens}</dd></div>
        </dl>
      </div>
    </section>
    <section className="ui-settings-group">
      <h3 id="usage-by-user">Usage by user</h3>
      <div className="settings-card usage-members">
        <table aria-labelledby="usage-by-user">
          <thead>
            <tr><th scope="col">User</th><th scope="col">Requests</th><th scope="col">Tokens</th></tr>
          </thead>
          <tbody>
            {members.map(user => <tr key={user.id}>
              <th scope="row">
                <div className="usage-person">
                  <UserAvatar user={user}/>
                  <span>{user.name}<small>{user.title}</small></span>
                </div>
              </th>
              <td>{emptyUsage.requests}</td>
              <td>{emptyUsage.tokens}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  </div>
}
