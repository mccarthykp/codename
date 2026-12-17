import { useState, type FormEvent } from 'react'
import { modelProviders, repository, type ModelProvider, type WorkspaceModel } from '../core'
import { OverlayPresence } from '../shell/OverlayPresence'
import { SelectControl } from '../shell/SelectControl'
import { Dialog, Feedback, messageOf } from './shared'

type Props = { actorId: string; configuration: WorkspaceModel | null }

export function AgentSettings({actorId, configuration}: Props) {
  const [draft, setDraft] = useState<WorkspaceModel | null>(null)
  const selected = draft ?? configuration
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saved = configuration && selected?.provider === configuration.provider && selected.model.trim() === configuration.model
    && (configuration.provider !== 'local' || (selected.provider === 'local' && selected.endpoint.trim() === configuration.endpoint))

  function change(value: WorkspaceModel | null) {
    setError('')
    setDraft(value)
  }

  async function save(next: WorkspaceModel | null) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(actorId, {type:'setWorkspaceModel', configuration:next})
      setDraft(null)
      setConfirming(false)
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (selected && !saved) void save(selected)
  }

  function cancel() {
    if (busy) return
    setError('')
    setConfirming(false)
  }

  return <div className="agent-settings">
    <div className="settings-card">
      <div className="setting-toggle-row">
        <div><strong>codename model</strong>
          <small>Provided by codename for product help and questions about data each user can access.</small>
        </div>
      </div>
    </div>
    <header>
      <h3>Workspace model</h3>
      <p>Choose one provider for everyone who can use the codename skill to build custom modules, tabs and workflows.</p>
    </header>
    <form className="mg mg-form mg-add-user" aria-label="Workspace model" onSubmit={submit}>
      <div className="settings-card mg-user-fields">
        <div className="mg-role-field">
          <span id="model-provider">Provider</span>
          <SelectControl aria-labelledby="model-provider" value={selected?.provider ?? ''} required disabled={busy}
            onChange={event => {
              const provider = event.target.value as ModelProvider
              change(provider === 'local' ? {provider, model:'', endpoint:''} : {provider, model:''})
            }}>
            <option value="" disabled>Select provider</option>
            {Object.entries(modelProviders).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
          </SelectControl>
        </div>
        {selected && <label>Model ID
          <input required maxLength={128} placeholder="Enter model ID" autoComplete="off" autoCapitalize="none"
            spellCheck={false} disabled={busy} value={selected.model} onChange={event => change({...selected, model:event.target.value})} />
        </label>}
        {selected?.provider === 'local' && <label className="model-endpoint">Server URL
          <input required maxLength={512} inputMode="url" placeholder="http://localhost:1234/v1" autoComplete="off"
            autoCapitalize="none" spellCheck={false} disabled={busy} value={selected.endpoint}
            onChange={event => change({...selected, endpoint:event.target.value})} />
        </label>}
      </div>
      <small id="model-demo">Settings are saved in this browser only. No provider is contacted. Leave out API keys and other credentials.</small>
      {!confirming && <Feedback error={error} />}
      <div className="mg-actions">
        {saved && <button type="button" className="mg-btn" disabled={busy}
          onClick={() => {setError(''); setConfirming(true)}}>Remove provider</button>}
        {draft && !saved && <button type="button" className="mg-btn" disabled={busy} onClick={() => change(null)}>
          Cancel
        </button>}
        <button type="submit" className="mg-btn primary" aria-describedby="model-demo"
          disabled={busy || !!saved || !selected?.model.trim() || (selected.provider === 'local' && !selected.endpoint.trim())}>
          {saved ? 'Saved' : busy ? 'Saving…' : 'Save configuration'}
        </button>
      </div>
    </form>
    <OverlayPresence>
      {confirming && configuration && <Dialog title="Remove workspace provider?" confirmation close={cancel}>
        <p className="mg-description">This removes {modelProviders[configuration.provider]} for everyone in the workspace. Model permissions stay in place.</p>
        <Feedback error={error} />
        <div className="mg-actions">
          <button type="button" className="mg-btn" disabled={busy} onClick={cancel}>Cancel</button>
          <button type="button" className="mg-btn danger" disabled={busy} onClick={() => void save(null)}>Remove provider</button>
        </div>
      </Dialog>}
    </OverlayPresence>
  </div>
}
