import { useId, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Eye, EyeOff, KeyRound, Settings, ShieldCheck, Wallet } from 'lucide-react'
import { Button, IconButton, Input } from '../../design/controls'
import { Dialog, DialogActions } from '../../design/Dialog'
import { SettingsGroup } from '../../design/workflows'
import { effortLabels, effortLevels, modelCatalog, modelLabel, modelProviders, providers,
  type ModelProvider, type ProviderConfig } from '../../core'
import { Disclosure, OverlayPresence } from '../../shell/OverlayPresence'
import { SettingSwitch, SettingToggleRow } from '../../shell/SettingToggleRow'
import { hostModels } from './modelClient'
import type { ModelAdmin } from './modelAdmin'
import type { ModelSettings } from '../../core/modelResponses'
import { Allowances } from './Allowances'
import { ProviderIcon } from './ProviderIcon'

export type AdminView = {admin:ModelAdmin; data:ModelSettings}
const sections = [
  {name:'Configuration',icon:Settings},
  {name:'Allowances',icon:Wallet},
  {name:'Access',icon:ShieldCheck},
] as const
const toggle = <T,>(values:T[], value:T) => values.includes(value) ? values.filter(v => v !== value) : [...values,value]

function KeyForm({provider, saved, admin}:{provider:ModelProvider; saved:boolean; admin:ModelAdmin}) {
  const {save,busy} = admin
  const field = useRef<HTMLInputElement>(null)
  const [filled, setFilled] = useState(false)
  const [visible, show] = useState(false)
  const [error, setError] = useState('')
  const hint = useId()
  const name = modelProviders[provider]
  const prefix = provider === 'openai' ? 'sk-proj-' : 'sk-ant-api03-'
  async function submit(e:FormEvent) {
    e.preventDefault()
    const input = field.current!
    const key = input.value.trim()
    input.value = ''
    setFilled(false)
    show(false)
    if (hostModels ? !key.startsWith(prefix) || !/^[A-Za-z0-9_-]{20,480}$/.test(key.slice(prefix.length)) : key !== 'demo-key') {
      setError(hostModels ? 'Enter a standard ' + name + ' API key beginning with ' + prefix + '. Admin keys are not supported.' : 'Use only demo-key in this demo.')
      input.focus()
      return
    }
    setError('')
    await save({action:'key',provider,key})
  }
  return <form className="provider-key" onSubmit={submit}>
    <label htmlFor={hint+'-key'}>{saved ? 'Replace API key' : 'API key'}</label>
    <div className="provider-key-row">
      <div>
        <Input id={hint+'-key'} ref={field} type={visible ? 'text' : 'password'} autoComplete="new-password"
          spellCheck={false} autoCorrect="off" autoCapitalize="none" maxLength={512}
          placeholder={hostModels ? prefix+'…' : 'demo-key'} disabled={busy} aria-describedby={hint}
          aria-invalid={!!error} onChange={e => {setFilled(!!e.target.value.trim());setError('')}}/>
        <IconButton icon={visible ? EyeOff : Eye} label={visible ? 'Hide API key' : 'Show API key'}
          disabled={!filled || busy} onClick={() => show(!visible)}/>
      </div>
      <Button type="submit" variant="primary" disabled={busy || !filled}><Check size={16} aria-hidden="true"/>Save</Button>
    </div>
    <small id={hint}>{hostModels ? 'Use a restricted inference key. Saved keys cannot be displayed.' :
      'Demo only. Enter demo-key here. Never enter a real key.'}</small>
    {error && <small role="alert">{error}</small>}
  </form>
}

function ProviderCard({provider, data, admin}:AdminView & {provider:ModelProvider}) {
  const name = modelProviders[provider]
  const config = data.providers[provider]
  const {busy,save} = admin
  const [open, expand] = useState(false)
  const [confirm, requestRemoval] = useState(false)
  const id = useId()
  function configure(next:ProviderConfig) {
    void save({action:'configure', provider, config:next})
  }
  const status = !config ? 'Not configured' : !config.enabled ? 'Paused' : !config.models.length ?
    'No models enabled' : hostModels ? 'Key saved' : 'Demo connected'
  return <div className="settings-card provider-card" data-open={open}>
    <div className="setting-toggle-row provider-header">
      <button type="button" className="provider-name ui-stretched-action" aria-describedby={id+'-status'}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => expand(!open)}>
        <ProviderIcon provider={provider}/><strong>{name}</strong>
      </button>
      <small id={id+'-status'} data-on={!!config?.enabled && !!config.models.length}>{status}</small>
      <SettingSwitch title={'Enable '+name} checked={!!config?.enabled} disabled={busy || !config}
        onChange={() => config && configure({...config,enabled:!config.enabled})}/>
      <ChevronDown size={16} aria-hidden="true"/>
    </div>
    <Disclosure open={open}>
      <div id={id} className="provider-content">
        <KeyForm provider={provider} saved={!!config} admin={admin}/>
        <fieldset disabled={busy || !config?.enabled}>
          <legend>Models</legend>
          {!config && <small>Add an API key to enable models.</small>}
          <div className="model-options-grid">{modelCatalog[provider].map(({id,label}) =>
            <label key={id}><input type="checkbox" checked={config?.models.includes(id) ?? false}
              onChange={() => config && configure({...config,models:toggle(config.models,id)})}/>{label}</label>)}</div>
        </fieldset>
        {config && <Button variant="ghost" scale="small" onClick={() => requestRemoval(true)} disabled={busy}>Remove key</Button>}
      </div>
    </Disclosure>
    <OverlayPresence>{confirm && <Dialog title={'Remove '+name+' key?'} confirmation
      description="Everyone in this workspace will lose access to these models. Recorded usage and allowances will stay in place."
      close={() => !busy && requestRemoval(false)}>
      {admin.error && <p role="alert">{admin.error}</p>}
      <DialogActions>
        <Button disabled={busy} onClick={() => requestRemoval(false)}>Cancel</Button>
        <Button variant="destructive" disabled={busy} onClick={async () => {
          if (await save({action:'remove',provider})) requestRemoval(false)
        }}>Remove key</Button>
      </DialogActions>
    </Dialog>}</OverlayPresence>
  </div>
}

function Access({admin,data}:AdminView) {
  return <>
    <p className="agent-settings-description">Members also need the Workspace model permission. Restrict individual models to selected roles here.</p>
    {providers.map(provider => {
      const config = data.providers[provider]
      if (!config) return null
      return <SettingsGroup key={provider} title={modelProviders[provider]}>
        {!config.models.length && <p className="model-row">No models selected.</p>}
        {config.models.map(id => {
          const allowed = config.roles[id]
          function setRoles(list?:string[]) {
            const roles = {...config!.roles}
            if (list) roles[id] = list
            else delete roles[id]
            void admin.save({action:'configure',provider,config:{...config!,roles}})
          }
          return <fieldset key={id} className="model-row" disabled={admin.busy}>
            <legend>{modelLabel(id)}</legend>
            <label><input type="checkbox" checked={!allowed} onChange={() => setRoles(allowed ? undefined : [])}/>All eligible roles</label>
            {allowed && <div className="model-options-grid">
              {admin.roles.map(role => <label key={role.id}><input type="checkbox" checked={allowed.includes(role.id)}
                onChange={() => setRoles(toggle(allowed,role.id))}/>{role.name}</label>)}
            </div>}
            {allowed?.length === 0 && <small>No role currently has access.</small>}
          </fieldset>
        })}
      </SettingsGroup>
    })}
    <SettingsGroup title="Reasoning effort">
      <div className="model-options-grid model-row">{effortLevels.map(level =>
        <label key={level}><input type="checkbox" checked={data.effortLevels.includes(level)}
          disabled={admin.busy || data.effortLevels.length === 1 && data.effortLevels[0] === level}
          onChange={() => void admin.save({action:'efforts',effortLevels:toggle(data.effortLevels,level)})}/>{effortLabels[level]}</label>)}</div>
    </SettingsGroup>
  </>
}

export function AgentSettings({admin}:{admin:ModelAdmin}) {
  const [tab,select] = useState<typeof sections[number]['name']>('Configuration')
  const {data,error,busy,save} = admin
  if (!data) return error ? <div><p role="alert">{error}</p><Button onClick={admin.load}>Retry</Button></div> : <p role="status">Loading settings…</p>
  const configured = Object.keys(data.providers).length > 0
  const current = configured ? tab : 'Configuration'
  return <div className="agent-settings">
    <nav className="model-tabs" aria-label="Workspace model settings">
      {sections.map(({name,icon:Icon}) => <button key={name} type="button" aria-pressed={current === name}
        disabled={name !== 'Configuration' && !configured} onClick={() => {admin.clearError();select(name)}}>
        <Icon size={16} aria-hidden="true"/>{name}
      </button>)}
    </nav>
    {error && <p role="alert">{error}</p>}
    {current === 'Configuration' ? <>
      <div className="settings-card model-power">
        <SettingToggleRow title="AI features" checked={data.enabled} disabled={busy}
          description="Enable Agent for workspace admins and members with model access." onChange={() => void save({action:'power',enabled:!data.enabled})}/>
      </div>
      {data.enabled ? <section className="ui-settings-group model-providers">
        <h3>Providers</h3>
        {providers.map(provider => <ProviderCard key={provider} provider={provider} data={data} admin={admin}/>)}
        {configured && data.workspaceMicroUsd === 0 && <p className="model-notice">
          Spending is off until you set a workspace cap. <Button scale="small" onClick={() => select('Allowances')}>Set allowances</Button>
        </p>}
      </section> : <p className="model-notice"><KeyRound size={16} aria-hidden="true"/>
        {configured ? 'Workspace models are off. Your provider settings and allowances are saved.' :
          hostModels ? 'Connect OpenAI and Anthropic with a workspace API key for each provider. Keys are encrypted on the server.' :
          'Try OpenAI and Anthropic with a sample key. This demo never contacts a provider.'}</p>}
    </> : current === 'Allowances' ? <Allowances data={data} admin={admin}/> : <Access data={data} admin={admin}/>}
  </div>
}
