import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { defaultModelSettings, modelCatalog, monthUTC, repository, seatLimit, workspaceRoles, workspaceUsers,
  type EffortLevel, type ModelProvider, type ProviderConfig, type SeatLimit, type State } from '../../core'
import { compareNames } from '../../shell/compareNames'
import { readModelSettings, type ModelSettings } from '../../core/modelResponses'
import { hostModels, modelRequest } from './modelClient'

type Change =
  | {action:'power'; enabled:boolean}
  | {action:'key'; provider:ModelProvider; key:string}
  | {action:'remove'; provider:ModelProvider}
  | {action:'configure'; provider:ModelProvider; config:ProviderConfig}
  | {action:'efforts'; effortLevels:EffortLevel[]}
  | {action:'budget'; defaultMicroUsd:number; workspaceMicroUsd:number}
  | {action:'seat'; user:string; period:string} & SeatLimit

function demoSettings(state:State):ModelSettings {
  const config = state.workspaceModel ?? defaultModelSettings()
  const period = monthUTC()
  const seats = workspaceUsers(state).sort(compareNames).map(({id,name,title,role}) =>
    ({id,name,title,role,...seatLimit(config,id,period)}))
  return {...config,period,seats,usage:[],canReadUsage:true,canManage:true}
}

function applyDemo(state:State, change:Change) {
  const next = structuredClone(state.workspaceModel ?? defaultModelSettings())
  next.revision++
  switch (change.action) {
    case 'power': next.enabled = change.enabled; break
    case 'key':
      if (change.key !== 'demo-key') throw new Error('Use only demo-key in this demo.')
      next.providers[change.provider] ??= {enabled:true,models:[modelCatalog[change.provider].at(-1)!.id],roles:{}}
      break
    case 'remove': delete next.providers[change.provider]; break
    case 'configure': next.providers[change.provider] = change.config; break
    case 'efforts': next.effortLevels = change.effortLevels; break
    case 'budget':
      next.defaultMicroUsd = change.defaultMicroUsd
      next.workspaceMicroUsd = change.workspaceMicroUsd
      break
    case 'seat': {
      const {user,period,paused,topUpMicroUsd,allowanceMicroUsd} = change
      if (monthUTC() !== period) throw new Error('The month changed. Reopen allowances to try again.')
      next.overrides[user] = {period,paused,topUpMicroUsd,allowanceMicroUsd}
      break
    }
  }
  return next
}

export type ModelAdmin = ReturnType<typeof useModelAdmin>
export function useModelAdmin(state:State, actorId:string, admin:boolean, usageOpen:boolean) {
  const [remote, setRemote] = useState<{actorId:string; value:ModelSettings}>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController>()
  const mutation = useRef<AbortController>()
  const data = useMemo(() => {
    if (!admin) return undefined
    if (!hostModels) return demoSettings(state)
    return remote?.actorId === actorId ? remote.value : undefined
  },[actorId,admin,remote,state])
  const load = useCallback(async () => {
    request.current?.abort()
    const controller = request.current = new AbortController()
    try {
      const result = await modelRequest('',controller.signal)
      if (!result.ok) throw new Error()
      const value = readModelSettings(await result.json())
      if (!controller.signal.aborted) {
        setRemote({actorId,value})
        if (!value.enabled) window.dispatchEvent(new CustomEvent('workspace-models-changed',{detail:false}))
        setError('')
      }
    } catch {
      if (!controller.signal.aborted) {
        setRemote(undefined)
        setError('Workspace model settings are unavailable. Check your session and try again.')
      }
    }
  },[actorId])
  useEffect(() => {
    setRemote(undefined)
    setBusy(false)
    setError('')
    if (!admin || !hostModels) return
    void load()
    return () => {
      request.current?.abort()
      mutation.current?.abort()
      mutation.current = undefined
    }
  },[actorId,admin,load])
  useEffect(() => {
    if (!admin || !hostModels || !usageOpen || busy) return
    const refresh = () => { if (!document.hidden && !mutation.current) void load() }
    refresh()
    document.addEventListener('visibilitychange',refresh)
    const timer = window.setInterval(refresh,15_000)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange',refresh)
    }
  },[actorId,admin,load,usageOpen,busy])

  async function save(change:Change) {
    if (mutation.current || !data?.canManage || !admin) return false
    const controller = mutation.current = new AbortController()
    setBusy(true)
    setError('')
    try {
      if (hostModels) {
        request.current?.abort()
        const result = await modelRequest('',controller.signal,JSON.stringify({...change,revision:data.revision}))
        if (controller.signal.aborted) return false
        if (result.status === 409) {
          await load()
          if (!controller.signal.aborted) setError('Settings changed. Review the current values and try again.')
          return false
        }
        if (result.status === 403 || result.status === 401) setRemote(undefined)
        if (!result.ok) throw new Error()
        const value = readModelSettings(await result.json())
        if (controller.signal.aborted) return false
        setRemote({actorId,value})
        window.dispatchEvent(new CustomEvent('workspace-models-changed',{detail:value.enabled}))
      } else {
        await repository.execute(actorId,{type:'setWorkspaceModel',configuration:applyDemo(state,change)})
      }
      return true
    } catch (e) {
      if (!controller.signal.aborted) {
        if (hostModels) window.dispatchEvent(new CustomEvent('workspace-models-changed',{detail:false}))
        setError(!hostModels && e instanceof Error ? e.message : 'Could not confirm the change. Refresh settings before trying again.')
      }
      return false
    } finally {
      if (mutation.current === controller) {
        mutation.current = undefined
        setBusy(false)
      }
    }
  }
  const roles = hostModels ? Array.from(new Map(data?.seats.map(s => [s.role,{id:s.role,name:s.title}])).values())
    : workspaceRoles(state).filter(r => r.permissions.includes('workspaceModel'))
  return {data,roles,save,busy,error,load,clearError:() => setError('')}
}
