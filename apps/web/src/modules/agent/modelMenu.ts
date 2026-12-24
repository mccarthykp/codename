import { useEffect } from 'react'
import { repository } from '../../core'
import { readModelSession } from '../../core/modelResponses'
import { hostModels, modelRequest } from './modelClient'

// Resolve access once for the whole shell, before mounting either composer.
// A model change in another tab only invalidates access. The host must confirm it.
export function useModelSession(userId:string) {
  useEffect(() => {
    if (!hostModels) return
    let current:AbortController | undefined
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('workspace-models-changed') : undefined
    async function load() {
      current?.abort()
      const controller = current = new AbortController()
      try {
        const response = await modelRequest('/available', controller.signal)
        if (!response.ok) throw new Error()
        const session = readModelSession(await response.json(), userId)
        if (!controller.signal.aborted) repository.setModelSession(session)
      } catch { if (!controller.signal.aborted) repository.setModelSession(null) }
    }
    function changed(event: Event) {
      const disabled = event instanceof CustomEvent ? event.detail === false : (event as MessageEvent).data === false
      if (disabled) repository.setModelSession(null)
      if (event instanceof CustomEvent) channel?.postMessage(!disabled)
      void load()
    }
    const refresh = () => { if (!document.hidden) void load() }
    repository.setModelSession(null)
    void load()
    window.addEventListener('focus',load)
    window.addEventListener('workspace-models-changed',changed)
    document.addEventListener('visibilitychange',refresh)
    channel?.addEventListener('message',changed)
    const timer = window.setInterval(refresh,15_000)
    return () => {
      current?.abort()
      window.clearInterval(timer)
      channel?.close()
      window.removeEventListener('focus',load)
      window.removeEventListener('workspace-models-changed',changed)
      document.removeEventListener('visibilitychange',refresh)
    }
  },[userId])
}
