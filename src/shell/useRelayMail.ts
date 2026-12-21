import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mailConversationId, type MailHeader, type MailHistory } from '../core'

export const mailEnabled = import.meta.env.VITE_WORKSPACE_MAIL === 'true'

async function readHistory(userId: string, signal: AbortSignal, q?: string) {
  const search = q !== undefined
  const path = search ? 'search' : 'history?' + new URLSearchParams({userId})
  const response = await fetch('/api/mail/' + path, {
    signal, cache:'no-store', redirect:'error',
    ...(search && {method:'POST', body:new URLSearchParams({userId, q})}),
  })
  if (response.status === 204) return
  if (!response.ok) throw new Error('Mailbox unavailable')
  const data: MailHistory = await response.json()
  if (data.userId !== userId || !data.email || typeof data.email !== 'string' || !Array.isArray(data.items)) {
    throw new Error('Invalid mailbox')
  }
  const items = data.items.filter(row => row?.id && typeof row.id === 'string' && typeof row.from === 'string' &&
    (row.threadId == null || typeof row.threadId === 'string') &&
    (row.unread == null || typeof row.unread === 'boolean') &&
    typeof row.subject === 'string' && (row.body == null || typeof row.body === 'string') &&
    Number.isFinite(Date.parse(row.createdAt)) &&
    (row.recipients == null || Array.isArray(row.recipients) && row.recipients.every(address => typeof address === 'string')))
  const directory = Object.fromEntries(Object.entries(data.directory ?? {}).filter(([,address]) => typeof address === 'string'))
  return {...data, items, directory}
}

// The socket sends invalidations only. Retrieve content over the same verified
// HTTP session, coalescing bursts without racing a previous mailbox response.
function watchMailbox(userId:string, refresh:() => void, realtime:boolean, expired:() => void) {
  let ws:WebSocket | undefined
  let retry:number | undefined
  let pending:number | undefined
  let poll:number | undefined
  let closed = false
  let failures = 0
  function schedulePoll() {
    clearInterval(poll)
    const delay = ws?.readyState === WebSocket.OPEN ? 300_000 : 90_000
    poll = window.setInterval(() => { if (!document.hidden) refresh() }, delay)
  }
  function connect() {
    if (closed || document.hidden || !realtime || ws) return
    const url = new URL('/api/mail/events', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('userId', userId)
    let openedAt = 0
    const reconnect = (event?: CloseEvent) => {
      ws = undefined
      if (closed) return
      if (event?.code === 1008) {
        closed = true
        expired()
        return
      }
      // A provider can reject its watch *after* the socket upgrade. Only
      // reset backoff once we know the subscription was healthy.
      if (openedAt && performance.now() - openedAt >= 30_000) failures = 0
      schedulePoll()
      const backoff = Math.min(60_000, 1_000 * 2 ** failures++)
      retry = window.setTimeout(connect, backoff * (0.8 + Math.random() * 0.4))
    }
    try { ws = new WebSocket(url) } catch { reconnect(); return }
    ws.onopen = () => {
      openedAt = performance.now()
      if (failures) refresh()
      schedulePoll()
    }
    ws.onmessage = ({data}) => {
      if (document.hidden || pending || typeof data !== 'string' || data.length > 256) return
      try { if (JSON.parse(data)?.type !== 'mail.changed') return } catch { return }
      failures = 0
      pending = window.setTimeout(() => { pending = undefined; refresh() }, 180)
    }
    ws.onclose = reconnect
  }
  function visibility() {
    if (!document.hidden) {
      clearTimeout(retry)
      connect()
      refresh()
    }
  }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('online', visibility)
  schedulePoll()
  connect()
  return () => {
    closed = true
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('online', visibility)
    clearTimeout(retry)
    clearTimeout(pending)
    clearInterval(poll)
    if (ws) {
      ws.onmessage = ws.onopen = ws.onclose = null
      ws.close()
    }
  }
}

// The local demo never opens a socket. Keep live data out of browser storage
// and clear server search results on account changes, disconnect or unmount.
export function useRelayMail(userId: string, query: string, peer?: {id:string; email?:string}) {
  const [mailbox, setMailbox] = useState<MailHistory>()
  const [result, setResult] = useState<{query:string; data:MailHistory}>()
  const lookup = useRef<AbortController>()
  const current = mailbox?.userId === userId ? mailbox : undefined
  const realtime = current?.realtime
  const email = current?.email
  useEffect(() => {
    if (!mailEnabled) return
    async function refresh() {
      lookup.current?.abort()
      lookup.current = new AbortController()
      const {signal} = lookup.current
      try {
        const data = await readHistory(userId, signal)
        if (!signal.aborted && data) setMailbox(data)
      } catch {
        if (!signal.aborted) setMailbox(undefined)
      }
    }
    if (realtime === undefined) void refresh()
    const stop = typeof realtime === 'boolean' ? watchMailbox(userId, refresh, realtime, () => {
      lookup.current?.abort()
      setResult(undefined)
      setMailbox(undefined)
    }) : undefined
    window.addEventListener('focus', refresh)
    return () => {
      stop?.()
      lookup.current?.abort()
      window.removeEventListener('focus', refresh)
    }
  }, [userId, realtime])

  // Search the provider as well as recent mail when switching from a chat.
  const term = query.trim() || (peer && (current?.directory?.[peer.id] || peer.email)) || ''
  useEffect(() => {
    setResult(undefined)
    if (!mailEnabled || !email || !current?.searchable || term.length < 3 || term.length > 160) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const data = await readHistory(userId, controller.signal, term)
        if (!controller.signal.aborted && data?.email === email) setResult({query:term, data})
      } catch { /* Recent results remain usable if provider search is unavailable. */ }
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [userId, email, term, current?.searchable])

  const history = useMemo(() => {
    if (!current || !result || term !== result.query || result.data.userId !== userId || result.data.email !== email) return current
    const unique = new Map(current.items.map(item => [item.id, item]))
    for (const item of result.data.items) unique.set(item.id, item)
    return {...current, items:Array.from(unique.values())}
  }, [current, result, userId, term, email])

  // An older thread opened from a provider search must survive clearing
  // the filter. Keep only its extra messages until the next mailbox refresh.
  const retainThread = useCallback((id:string) => {
    if (!result || result.query !== term || result.data.userId !== userId) return
    setMailbox(old => {
      if (!old || old.email !== result.data.email || old.userId !== userId) return old
      const known = new Set(old.items.map(item => item.id))
      const extra = result.data.items.filter(item => !known.has(item.id) && mailConversationId(item) === id)
      return extra.length ? {...old,items:[...old.items,...extra]} : old
    })
  }, [result,term,userId])

  const mail = useMemo(() => ({
    // Some hosts resolve a single verified recipient on demand instead of
    // exposing the entire workspace directory with history.
    onRecipient(email:string, id:string, address:string) {
      setMailbox(old => {
        if (old && (old.userId !== userId || old.email !== email || old.directory?.[id] === address)) return old
        return {...old, userId, email, items:old?.items ?? [], directory:{...old?.directory,[id]:address}}
      })
    },
    onSent(email: string, header: MailHeader) {
      setMailbox(old => {
        const prior = old?.userId === userId && old.email === email ? old : undefined
        return {...prior, userId, email, items:[header, ...(prior?.items ?? [])]}
      })
    },
    onDisconnect() {
      lookup.current?.abort()
      setResult(undefined)
      setMailbox(undefined)
    },
  }), [userId])
  // Mail access is read-only. Keep only opaque receipt IDs in this tab,
  // independent of chat receipts and personal Mark as unread reminders.
  const receiptKey = 'codename.relay.mail.read.' + JSON.stringify([import.meta.env.VITE_RELAY_WORKSPACE, userId])
  const [receipts,setReceipts] = useState(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem(receiptKey) ?? '[]')) }
    catch { return new Set<string>() }
  })
  const readMail = useCallback((ids:string[]) => {
    setReceipts(previous => new Set([...previous,...ids]))
  }, [])
  useEffect(() => {
    if (!receipts.size) return
    try { sessionStorage.setItem(receiptKey,JSON.stringify([...receipts])) } catch { /* In-memory only. */ }
  }, [receipts, receiptKey])
  return {history, mail, receipts, readMail, retainThread}
}
