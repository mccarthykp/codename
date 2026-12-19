import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { mailEnabled as enabled } from './useRelayMail'
import { Send } from 'lucide-react'
import { useEmoji } from './Emoji'
import type { MailHeader, User } from '../core'

const labels = {google:'Google Workspace', microsoft:'Microsoft 365'}
type Provider = keyof typeof labels
type Account = {
  userId: string
  email: string
  recipient?: string
  external: boolean
  connected?: Provider
  providers: Provider[]
}

// The server supplies the verified sender and resolves workspace recipients.
// No provider secrets or message bodies are written to demo storage.
export function EmailComposer({userId, contact, address = '', onSent, onDisconnect, autoConvert}: {
  autoConvert:boolean; userId:string; contact?:User; address?:string; onSent:(email:string, header:MailHeader) => void; onDisconnect:() => void
}) {
  const [account, setAccount] = useState<Account>()
  const [error, setError] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState({to:address, subject:'', body:''})
  const input = useRef<HTMLTextAreaElement>(null)
  const change = useCallback((body:string) => setDraft(previous => ({...previous, body})), [])
  const emoji = useEmoji({userId, input, value:draft.body, change, autoConvert, disabled:busy})
  const allowed = contact ? !!account?.recipient : account?.external
  const sendable = allowed && account?.connected && (contact || draft.to.trim()) && draft.subject.trim() && draft.body.trim()

  useEffect(() => {
    if (!enabled) return
    const query = new URLSearchParams({userId})
    if (contact) query.set('recipientId', contact.id)
    let controller: AbortController
    async function refresh() {
      controller?.abort()
      controller = new AbortController()
      const {signal} = controller
      try {
        const result = await fetch('/api/mail/status?' + query, {signal, cache:'no-store', redirect:'error'})
        if (!result.ok) throw new Error()
        const data: Account = await result.json()
        if (!data.email || data.userId !== userId || !Array.isArray(data.providers)) throw new Error()
        if (!signal.aborted) {
          setAccount(data)
          setLookupError('')
        }
      } catch {
        if (!signal.aborted) {
          setAccount(undefined)
          setLookupError('Sign in with a verified workspace email to continue.')
        }
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('focus', refresh)
    }
  }, [contact?.id, userId])

  async function disconnect() {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const response = await fetch('/api/mail/disconnect', {
        method:'POST', redirect:'error', body:new URLSearchParams({userId}),
      })
      if (response.status !== 204) throw new Error()
      onDisconnect()
      setAccount(current => current && {...current, connected:undefined})
    } catch {
      setError('Could not disconnect this account. Please try again.')
    } finally { setBusy(false) }
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (!sendable || busy) return
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const response = await fetch('/api/mail/send', {
        method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({userId, subject:draft.subject, body:draft.body,
          ...(contact ? {recipientId:contact.id} : {to:draft.to.trim()})}),
      })
      if (response.status !== 202) {
        setError(response.status === 409 ? 'Disconnect and reconnect your verified email account to continue.' :
          response.status === 403 ? 'You don’t have permission to email this recipient.' :
          'Email was not confirmed. Check your connected account before retrying.')
        return
      }
      onSent(account.email, {id:crypto.randomUUID(), from:account.email, recipients:[account.recipient || draft.to.trim()],
        subject:draft.subject, body:draft.body, createdAt:new Date().toISOString()})
      setDraft({to:address, subject:'', body:''})
      setStatus('Your email provider accepted the message.')
      input.current?.focus({preventScroll:true})
    } catch {
      setError('Email was not confirmed. Check Sent in your email account before retrying.')
    } finally { setBusy(false) }
  }

  return <section className="thread-email overlay-scroll" aria-label="Email composer">
    {account && <div className="provider-links"><small>From {account.email}</small>
      {account.connected && <button type="button" className="shell-button" disabled={busy} onClick={disconnect}>Disconnect</button>}
    </div>}
    <form className="email-draft" onSubmit={send}>
      <label>To<input aria-label="To" type={contact ? 'text' : 'email'} required maxLength={254}
        placeholder="name@company.com" readOnly={!!contact || busy}
        value={contact ? account?.recipient ?? contact.email ?? contact.name : draft.to}
        onChange={event => setDraft({...draft, to:event.target.value})}/></label>
      <label>Subject<input aria-label="Subject" required maxLength={180} value={draft.subject} readOnly={busy}
        onChange={event => setDraft({...draft, subject:event.target.value})}/></label>
      <textarea ref={input} rows={5} aria-label="Email body" placeholder="Write an email…" required maxLength={16000}
        value={draft.body} readOnly={busy} {...emoji.textareaProps} onChange={emoji.onChange} onKeyDown={emoji.onKeyDown}/>
      <div>
        <small>{!enabled ? 'Sending requires a connected work account.' :
          !account ? lookupError || 'Checking workspace email…' : !allowed ? (contact ? 'No verified email for this contact.' :
          'External email requires permission.') : account.connected ? labels[account.connected] : 'Connect your work account to send email.'}</small>
        <div className="email-tools">
          {emoji.button}
          <button className="shell-button" type="submit" disabled={!sendable || busy}><Send size={16} aria-hidden="true"/>Send email</button>
        </div>
      </div>
    </form>
    {account && !account.connected && <form className="provider-links" method="post" action="/api/mail/connect"
      target="_blank" rel="noopener">
      <input type="hidden" name="userId" value={userId}/>
      {account.providers.map(provider => <button key={provider} type="submit" className="shell-button" name="provider"
        value={provider}>Connect {labels[provider]}</button>)}
    </form>}
    {error && <span role="alert">{error}</span>}
    {status && <span role="status">{status}</span>}
  </section>
}
