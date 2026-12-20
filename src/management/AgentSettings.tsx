import { Form } from '../design/workflows'
import { Button, Input } from '../design/controls'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ModelPicker } from './ModelPicker'
import { ProviderButton } from './ProviderButton'
import { effortLabels, effortLevels, enabledEfforts, modelOptions, modelProviders, repository, type HostedProvider, type ModelProvider, type WorkspaceModel } from '../core'
import { OverlayPresence } from '../shell/OverlayPresence'
import { SelectControl } from '../shell/SelectControl'
import { openAuthorization, sampleKey, usesProviderSignIn } from './modelConnection'
import { Dialog, DialogActions } from '../design/Dialog'
import { Feedback, messageOf } from './shared'

const effortOptions = effortLevels.map(id => ({id, label:effortLabels[id]}))

type Props = { actorId: string; configuration: WorkspaceModel | null }

export function AgentSettings({actorId, configuration}: Props) {
  const [draft, setDraft] = useState<WorkspaceModel | null>(null)
  const selected = draft ?? configuration
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<HostedProvider | null>(null)
  const [authorization, setAuthorization] = useState<'idle' | 'confirmed' | 'canceled'>('idle')
  const cancelTab = useRef<(() => void) | null>(null)
  const keyField = useRef<HTMLInputElement>(null)
  const method = selected?.method ?? (selected?.provider === 'local' ? '' : 'demo-api-key')
  const connected = configuration && selected?.provider === configuration.provider && method === (configuration.method ?? '')
    && (selected.provider !== 'local' || (configuration.provider === 'local' && selected.endpoint.trim() === configuration.endpoint))
  const levels = selected ? enabledEfforts(selected) : []
  const saved = connected && selected.models.length === configuration.models.length
    && selected.models.every(id => configuration.models.includes(id))
    && levels.length === enabledEfforts(configuration).length && levels.every(level => enabledEfforts(configuration).includes(level))
  const waiting = pending !== null
  const signingIn = selected?.method === 'demo-sign-in'
  const liveSignIn = signingIn && usesProviderSignIn(selected.provider)
  const hasLiveProvider = usesProviderSignIn('openai') || usesProviderSignIn('anthropic')
  const needsSignIn = method === 'demo-sign-in' && (liveSignIn || !connected) && authorization !== 'confirmed'

  const status = authorization === 'canceled' ? 'Authorization canceled.' : signingIn
    ? liveSignIn && authorization === 'confirmed' ? 'Identity verified.' :
      !liveSignIn && (connected || authorization === 'confirmed') ? 'Demo authorization confirmed.' :
      undefined
    : connected && method === 'demo-api-key' ? 'Sample key accepted. No key was stored.' : undefined

  useEffect(() => () => cancelTab.current?.(), [])

  function change(value: WorkspaceModel | null) {
    setError('')
    setDraft(value)
  }

  function resetConnection(value: WorkspaceModel | null) {
    cancelTab.current?.()
    cancelTab.current = null
    setPending(null)
    setAuthorization('idle')
    if (keyField.current) keyField.current.value = ''
    change(value)
  }

  function signIn(provider: HostedProvider) {
    if (busy || waiting) return
    setError('')
    if (keyField.current) keyField.current.value = ''
    // Keep the existing configuration until the chosen provider confirms the new tab.
    cancelTab.current = openAuthorization(provider, result => {
      cancelTab.current = null
      setPending(null)
      if (result === 'failed') {
        setError('Sign-in could not be verified. Please try again.')
        return
      }
      if (result === 'confirmed') {
        const previous = selected?.provider === provider ? selected : configuration?.provider === provider ? configuration : null
        change({provider, models:previous?.models ?? [], effortLevels:previous?.effortLevels, method:'demo-sign-in'})
      }
      setAuthorization(result)
    })
    if (cancelTab.current) setPending(provider)
    else setError('Allow a new tab for this site and try signing in again.')
  }

  async function save(next: WorkspaceModel | null) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await repository.execute(actorId, {type:'setWorkspaceModel', configuration:next})
      resetConnection(null)
      if (next && liveSignIn) setAuthorization('confirmed')
      setConfirming(false)
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (waiting || !selected?.models.length || !levels.length || saved || needsSignIn) return
    // Read the sample only at submit time. Never include the field in a command.
    const input = keyField.current
    if (method === 'demo-api-key' && !connected && !input) return
    if (input) {
      const valid = input.value === sampleKey
      input.value = ''
      if (!valid) {
        setError('Only the sample key “' + sampleKey + '” works in this demo.')
        input.focus()
        return
      }
    }
    void save(method === 'demo-api-key' ? {...selected, method} : selected)
  }

  function cancel() {
    if (busy) return
    setError('')
    setConfirming(false)
  }

  const providerButtons = <div className="model-alternative">
    <span className="model-choice-divider">or</span>
    <div className="model-sign-in">
      {(['openai', 'anthropic'] as const).map(provider => <ProviderButton key={provider} provider={provider}
        pending={pending === provider} disabled={busy || waiting} onClick={() => signIn(provider)} />)}
    </div>
  </div>

  return <div className="agent-settings">
    <p className="agent-settings-description">Choose a provider for an API key or local server, or sign in directly below.</p>
    <Form className="mg mg-add-user" aria-label="Workspace model" onSubmit={submit}>
      <div className="settings-card mg-user-fields">
        <div className="mg-role-field">
          <span id="model-provider">Provider</span>
          <SelectControl aria-labelledby="model-provider" value={signingIn ? '' : selected?.provider ?? ''} disabled={busy || waiting}
            onChange={event => {
              const provider = event.target.value as ModelProvider
              const previous = selected?.provider === provider ? selected : null
              const options = {models:previous?.models ?? [], effortLevels:previous?.effortLevels}
              resetConnection(provider === 'local' ? {provider, ...options, endpoint:''} : {provider, ...options, method:'demo-api-key'})
            }}>
            <option value="" disabled>Select provider</option>
            {Object.entries(modelProviders).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
          </SelectControl>
          {(!selected || signingIn) && providerButtons}
        </div>
        {signingIn && <div className="mg-role-field">
          <span>Provider sign-in</span>
          <span className="model-identity">{modelProviders[selected.provider]}</span>
        </div>}
        {selected && <>
          <ModelPicker key={selected.provider} label="models" options={modelOptions(selected.provider, configuration)}
            selected={selected.models} disabled={busy || waiting} change={models => change({...selected, models})}/>
          <ModelPicker label="effort levels" options={effortOptions} selected={levels}
            disabled={busy || waiting} change={effortLevels => change({...selected, effortLevels})}/>
        </>}
        {selected?.provider === 'local' && <label>Server URL
          <Input required maxLength={512} inputMode="url" placeholder="http://localhost:1234/v1" autoComplete="off"
            autoCapitalize="none" spellCheck={false} disabled={busy || waiting} value={selected.endpoint}
            onChange={event => change({...selected, endpoint:event.target.value})} />
        </label>}
        {selected?.provider === 'local' && <div className="mg-role-field">
          <span id="model-method">Connection</span>
          <SelectControl aria-labelledby="model-method" value={method} disabled={busy || waiting}
            onChange={event => resetConnection({...selected, method:event.target.value === 'demo-api-key' ? 'demo-api-key' : undefined})}>
            <option value="">No authentication</option>
            <option value="demo-api-key">API key</option>
          </SelectControl>
        </div>}
        {selected && method === 'demo-api-key' && !connected && <label>Sample API key
          <Input type="password" ref={keyField} required autoComplete="new-password" spellCheck={false}
            autoCapitalize="none" aria-describedby="model-demo" placeholder="Enter sample key" disabled={busy || waiting}
            onChange={() => setError('')} />
        </label>}
        {selected && !signingIn && providerButtons}
      </div>
      <small id="model-demo">Demo models only. {selected && method === 'demo-api-key' && !connected &&
        <>Enter <strong>{sampleKey}</strong> as the sample key. Never enter a real key. </>}
        {hasLiveProvider
          ? 'Sign-in opens a new tab. Configured providers verify identity only. Other providers use simulated authorization.'
          : 'Sign-in opens a demo in a new tab. No provider is contacted.'}</small>
      {!confirming && <Feedback error={error} success={waiting ? 'Waiting for authorization…' : status} />}
      <div className="mg-actions">
        {waiting && <Button type="button" variant="outline"
          onClick={() => resetConnection(draft)}>Cancel sign-in</Button>}
        {configuration && !draft && !waiting && <Button type="button" variant="outline" disabled={busy}
          onClick={() => {setError(''); setConfirming(true)}}>Remove provider</Button>}
        {draft && !waiting && <Button type="button" variant="outline" disabled={busy} onClick={() => resetConnection(null)}>
          Cancel
        </Button>}
        <Button type="submit" variant="primary" aria-describedby="model-demo"
          disabled={busy || waiting || !!saved || needsSignIn || !levels.length || !selected?.models.length || (selected.provider === 'local' && !selected.endpoint.trim())}>
          {saved ? 'Saved' : busy ? 'Saving…' : 'Save configuration'}
        </Button>
      </div>
    </Form>
    <div className="settings-card">
      <div className="setting-toggle-row">
        <div><strong>codename model</strong>
          <small>Available independently of your workspace provider. Each user’s permissions determine what Agent can do with either model.</small>
        </div>
      </div>
    </div>
    <OverlayPresence>
      {confirming && configuration && <Dialog title="Remove workspace provider?" confirmation close={cancel}
        description={<>This removes {modelProviders[configuration.provider]} for everyone in the workspace. Model permissions stay in place.</>}>
        <Feedback error={error} />
        <DialogActions>
          <Button type="button" variant="outline" disabled={busy} onClick={cancel}>Cancel</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => void save(null)}>Remove provider</Button>
        </DialogActions>
      </Dialog>}
    </OverlayPresence>
  </div>
}
