import { useState, type FormEvent } from 'react'
import { Button, Input } from '../../design/controls'
import { Dialog, DialogActions } from '../../design/Dialog'
import { SettingsGroup } from '../../design/workflows'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { SettingToggleRow } from '../../shell/SettingToggleRow'
import { formatAllowance } from '../../shell/money'
import { parseUSD } from '../../core'
import type { AdminView } from './AgentSettings'
import type { Seat } from '../../core/modelResponses'

const fieldValue = (micro:number) => (micro / 1_000_000).toFixed(6).replace(/(\.\d{2}\d*?)0+$/,'$1')

function Dollars({label,value,change,placeholder,disabled}:{label:string; value:string; change:(value:string)=>void; placeholder?:string; disabled?:boolean}) {
  return <label>{label}
    <Input inputMode="decimal" autoComplete="off" value={value} disabled={disabled} maxLength={14}
      placeholder={placeholder} onChange={event => change(event.target.value)}/>
  </label>
}

function EditSeat({data,admin,member,close}:AdminView & {member:Seat; close:()=>void}) {
  const [override, change] = useState(member.allowanceMicroUsd === null ? '' : fieldValue(member.allowanceMicroUsd))
  const [extra, topUp] = useState(fieldValue(member.topUpMicroUsd))
  const [paused, pause] = useState(member.paused)
  const [error, setError] = useState('')
  async function submit(e:FormEvent) {
    e.preventDefault()
    try {
      setError('')
      if (await admin.save({action:'seat',user:member.id,paused,period:data.period,
        allowanceMicroUsd:override.trim() ? parseUSD(override) : null,topUpMicroUsd:parseUSD(extra)})) close()
    } catch (e) { setError((e as Error).message) }
  }
  return <Dialog title={member.name} description="Leave the monthly allowance blank to inherit the workspace default. Reset clears the override and top-up. Usage stays on record."
    className="seat-dialog" close={() => !admin.busy && close()}>
    <form className="budget-form" onSubmit={submit}>
      <Dollars label="Monthly allowance (USD)" value={override} change={change} placeholder={'Default · '+formatAllowance(data.defaultMicroUsd)}/>
      <Dollars label="Top-up this month (USD)" value={extra} change={topUp}/>
      <SettingToggleRow title="Pause model access" description="Block new workspace model requests for this person."
        checked={paused} onChange={() => pause(!paused)}/>
      {(error || admin.error) && <small role="alert">{error || admin.error}</small>}
      <DialogActions>
        <Button variant="ghost" disabled={admin.busy} onClick={() => {change('');topUp('0.00');setError('')}}>Reset</Button>
        <Button disabled={admin.busy} onClick={close}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={admin.busy}>Save</Button>
      </DialogActions>
    </form>
  </Dialog>
}

function Budget({data,admin}:AdminView) {
  const [base,setBase] = useState(fieldValue(data.defaultMicroUsd))
  const [cap,setCap] = useState(fieldValue(data.workspaceMicroUsd))
  const [error,setError] = useState('')
  async function submit(e:FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await admin.save({action:'budget',defaultMicroUsd:parseUSD(base),workspaceMicroUsd:parseUSD(cap)})
    } catch(e) { setError((e as Error).message) }
  }
  return <SettingsGroup title="Monthly limits">
    <form className="model-row budget-form" onSubmit={submit}>
      <div className="budget-fields">
        <Dollars label="Workspace cap (USD)" value={cap} change={setCap} disabled={admin.busy}/>
        <Dollars label="Default per user (USD)" value={base} change={setBase} disabled={admin.busy}/>
      </div>
      <small>Both providers share these limits. A zero cap blocks spending. Top-ups and usage reset on the first of each month at 00:00 UTC.</small>
      {error && <small role="alert">{error}</small>}
      <Button variant="primary" type="submit" disabled={admin.busy || (cap === fieldValue(data.workspaceMicroUsd) && base === fieldValue(data.defaultMicroUsd))}>Save limits</Button>
    </form>
  </SettingsGroup>
}

export function Allowances({data,admin}:AdminView) {
  const [editing,edit] = useState<string>()
  const member = data.seats.find(s => s.id === editing)
  return <>
    <Budget key={data.defaultMicroUsd+'-'+data.workspaceMicroUsd} data={data} admin={admin}/>
    <SettingsGroup title="User allowances">
      {data.seats.map(seat => <div className="model-row seat-row" key={seat.id}>
        <div><strong>{seat.name}</strong><small>{seat.title}</small></div>
        <div><strong className={seat.paused ? undefined : 'money'}>{seat.paused ? 'Paused' : formatAllowance((seat.allowanceMicroUsd ?? data.defaultMicroUsd)+seat.topUpMicroUsd)}</strong>
          <small>{seat.allowanceMicroUsd === null ? 'Default' : 'Override'}{seat.topUpMicroUsd ? ' + '+formatAllowance(seat.topUpMicroUsd) : ''}</small></div>
        <Button aria-label={'Edit allowance for '+seat.name} disabled={admin.busy} onClick={() => {admin.clearError();edit(seat.id)}}>Edit</Button>
      </div>)}
    </SettingsGroup>
    <OverlayPresence>
      {member && <EditSeat key={member.id+'-'+data.period+'-'+data.revision} data={data} admin={admin} member={member} close={() => edit(undefined)}/>}
    </OverlayPresence>
  </>
}
