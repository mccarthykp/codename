import { useEffect, useState } from 'react'
import { availableModels, type ModelMenu, type State } from '../core'
import { readModelMenu } from '../core/modelResponses'
import { hostModels, modelRequest } from './modelClient'

// The hosted picker receives only this session's permitted model IDs.
// It never requests keys, other people's limits or their usage.
export function useModelMenu(state:State,userId:string) {
  const [result,setResult] = useState<{userId:string; menu:ModelMenu | null}>()
  useEffect(() => {
    if (!hostModels) return
    let current:AbortController | undefined
    async function load() {
      current?.abort()
      const controller = current = new AbortController()
      try {
        const response = await modelRequest('/available', controller.signal)
        if (!response.ok) throw new Error()
        const menu = readModelMenu(await response.json())
        if (!controller.signal.aborted) setResult({userId,menu})
      } catch { if (!controller.signal.aborted) setResult(undefined) }
    }
    setResult(undefined)
    void load()
    window.addEventListener('focus',load)
    window.addEventListener('workspace-models-changed',load)
    return () => {
      current?.abort()
      window.removeEventListener('focus',load)
      window.removeEventListener('workspace-models-changed',load)
    }
  },[userId])
  if (hostModels) return result?.userId === userId ? result.menu : null
  return availableModels(state.workspaceModel,state.users.find(user => user.id === userId))
}
