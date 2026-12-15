import { useEffect, useRef, useState, type FormEvent } from 'react'

type Status = 'idle' | 'pending' | 'demo' | 'sent' | 'failed'

export function useSubmission(endpoint?: string) {
  const [status, setStatus] = useState<Status>('idle')
  const active = useRef<AbortController>()
  useEffect(() => () => active.current?.abort(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (active.current) return
    if (!endpoint?.trim()) {
      setStatus('demo')
      return
    }

    const fields = Array.from(new FormData(event.currentTarget), ([key, value]) => [key, String(value).trim()])
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort(), 10000)
    setStatus('pending')
    try {
      const response = await fetch(endpoint.trim(), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(Object.fromEntries(fields)),
        credentials: 'omit',
        signal: controller.signal,
      })
      setStatus(response.ok ? 'sent' : 'failed')
    } catch {
      setStatus('failed')
    } finally {
      clearTimeout(timeout)
      active.current = undefined
    }
  }

  return {status, submit, resetError: () => { if (status === 'failed') setStatus('idle') }}
}
