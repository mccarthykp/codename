import { Button, IconButton, Input, TextArea } from '../design/controls'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { mailEnabled as enabled } from './useRelayMail'
import { Send } from 'lucide-react'
import { AttachmentPicker } from './AttachmentPicker'
import { DraftAttachment } from './DraftAttachment'
import type { RelayFile } from '../core/relayFiles'
import { useEmoji } from './Emoji'
import { useShortcut } from './KeyBindings'
import { fold } from '../core/search'
import { compareNames } from './compareNames'
import { RecipientField, validAddress } from './RecipientField'
import type { Person } from './MessageFilter'
import type { MailHeader, User } from '../core'

const labels = {google:'Google Workspace', microsoft:'Microsoft 365'}
type Provider = keyof typeof labels
type Account = {
  userId: string
  email: string
  recipient?: string
  directory?: Record<string,string>
  contacts?: string[]
  connected?: Provider
  providers: Provider[]
}

// Encode only at send time. Email files never enter the chat draft store.
function encodeFile({file}:RelayFile) {
  return new Promise<{name:string; content:string}>((resolve,reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve({name:file.name, content:String(reader.result).split(',')[1]})
    reader.readAsDataURL(file.slice())
  })
}

// Static sample profiles predate the directory. Never use sample addresses for live mail.
const sample:Record<string,string> = {ops:'alex@shop.example', finance:'kyle@shop.example', admin:'kevin@shop.example'}

// The server supplies the verified sender and resolves workspace recipients.
// No provider secrets or message bodies are written to demo storage.
export function EmailComposer({userId, contact, participants, address = '', directory, hidden, onSent, onDisconnect, onRecipient, autoConvert}: {
  directory:Person[]; hidden?:boolean; onRecipient:(email:string,id:string,address:string) => void
  autoConvert:boolean; userId:string; contact?:User; participants?:string[]; address?:string; onSent:(email:string, header:MailHeader) => void; onDisconnect:() => void
}) {
  const [account, setAccount] = useState<Account>()
  const [error, setError] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState({subject:'', body:''})
  const [files, setFiles] = useState<RelayFile[]>([])
  const [chosen, setChosen] = useState<string[]>()
  const [query, setQuery] = useState('')
  const recipients = useMemo(() => {
    const choices = new Map<string, Person>()
    for (const address of account?.contacts ?? []) {
      if (!validAddress(address)) continue
      const id = address.toLowerCase()
      choices.set(id, {id, name:address, address, terms:[fold(address)]})
    }
    for (const person of directory) {
      const verified = person.user && (person.id === userId ? account?.email :
        person.id === contact?.id && account?.recipient || account?.directory?.[person.id])
      const email = verified || person.address || (!enabled && person.user && sample[person.id])
      if (!email || !validAddress(email)) continue
      const id = email.toLowerCase()
      if (person.user || !choices.has(id)) {
        choices.set(id, {...person, id, address:email, terms:[fold(person.name), fold(email)]})
      }
    }
    return [...choices.values()].sort(compareNames)
  }, [account, contact?.id, directory, userId])
  const initial = contact ? recipients.find(person => person.user?.id === contact.id)?.id : address.toLowerCase()
  const addresses = chosen ?? (participants
    ? recipients.filter(p => p.user && p.user.id !== userId && participants.includes(p.user.id)).map(p => p.id)
    : initial && validAddress(initial) ? [initial] : [])
  const pending = query.trim().toLowerCase()
  const envelope = pending ? [...new Set([...addresses, pending])] : addresses
  const input = useRef<HTMLTextAreaElement>(null)
  const emailKey = useShortcut('email')
  const change = useCallback((body:string) => setDraft(previous => ({...previous, body})), [])
  const emoji = useEmoji({userId, input, value:draft.body, change, autoConvert, disabled:busy})
  const sendable = account?.connected && envelope.length && envelope.every(validAddress) && draft.subject.trim() && draft.body.trim()

  useEffect(() => {
    if (!enabled || hidden) return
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
          const address = contact && (data.recipient || data.directory?.[contact.id])
          if (contact && address && validAddress(address)) onRecipient(data.email,contact.id,address)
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
  }, [contact?.id, hidden, userId, onRecipient])

  function addFiles(items:File[]) {
    if (!items.length) return
    setStatus('')
    const next = [...files, ...items.map(file => ({id:crypto.randomUUID(), file}))]
    if (next.length > 5 || next.reduce((sum, {file}) => sum + file.size, 0) > 2 * 1024 * 1024) {
      return setError('Attach up to 5 files totaling 2 MiB per email.')
    }
    if (items.some(({name}) => !name.trim() || /[\/\\\x00-\x1f\x7f]/.test(name) || new TextEncoder().encode(name).length > 255)) {
      return setError('Choose a shorter file name without slashes or control characters.')
    }
    setError('')
    setFiles(next)
  }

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
      const targets = envelope.map(to => {
        const id = recipients.find(person => person.id === to)?.user?.id
        const verified = id && (account.directory?.[id] || (id === contact?.id && account.recipient))
        return verified && verified.toLowerCase() === to ? {recipientId:id} : {to}
      })
      const attachments = files.length ? await Promise.all(files.map(encodeFile)).catch(() => null) : undefined
      if (attachments === null) return setError('Could not read the attached files. Remove them and try again.')
      const response = await fetch('/api/mail/send', {
        method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({userId, subject:draft.subject, body:draft.body, attachments,
          ...(targets.length === 1 ? targets[0] : {recipients:targets})}),
      })
      if (response.status !== 202) {
        setError(response.status === 409 ? 'Disconnect and reconnect your verified email account to continue.' :
          response.status === 403 ? 'Check your workspace session and recipients before retrying.' :
          response.status === 400 ? 'Check the recipient addresses, subject and body.' :
          'Email was not confirmed. Check your connected account before retrying.')
        return
      }
      onSent(account.email, {id:crypto.randomUUID(), from:account.email, recipients:envelope,
        subject:draft.subject, body:draft.body, createdAt:new Date().toISOString()})
      if (!contact && !address) setChosen(undefined)
      setFiles([])
      setDraft({subject:'', body:''})
      setQuery('')
      setStatus('Your email provider accepted the message.')
      input.current?.blur()
    } catch {
      setError('Email was not confirmed. Check Sent in your email account before retrying.')
    } finally { setBusy(false) }
  }

  return <section hidden={hidden} className="thread-email overlay-scroll" aria-label="Email composer">
    {account && <div className="provider-links"><small>From {account.email}</small>
      {account.connected && <Button type="button" variant="outline" disabled={busy} onClick={disconnect}>Disconnect</Button>}
    </div>}
    <form className="email-draft" onSubmit={send} onKeyDown={event => {
      // Never implicitly submit from To or Subject. A focused Send button
      // still supports normal keyboard activation.
      if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return
      if (event.target instanceof HTMLInputElement) return event.preventDefault()
      if (event.target !== input.current || event.shiftKey || event.altKey || (event.ctrlKey && event.metaKey)) return
      const key = event.ctrlKey ? 'Control+Enter' : event.metaKey ? 'Meta+Enter' : 'Enter'
      if (emailKey !== key) return
      event.preventDefault()
      if (!event.repeat && sendable && !busy) event.currentTarget.requestSubmit()
    }}>
      <RecipientField options={recipients} addresses={addresses} change={setChosen} query={query} search={setQuery} busy={busy}/>
      <label><Input placeholder="Subject" aria-label="Subject" required maxLength={180} value={draft.subject} readOnly={busy}
        onChange={event => setDraft({...draft, subject:event.target.value})}/></label>
      <TextArea ref={input} rows={5} enterKeyHint={emailKey === 'Enter' ? 'send' : 'enter'} aria-label="Email body" placeholder="Write an email…" required maxLength={16000}
        value={draft.body} readOnly={busy} {...emoji.textareaProps} onChange={emoji.onChange} onKeyDown={emoji.onKeyDown}/>
      {!!files.length && <div className="draft-files overlay-scroll" role="group" aria-label="Attachments">
        {files.map(({id, file}) => <DraftAttachment key={id} file={file} disabled={busy} rasterOnly
          remove={() => { setError(''); setFiles(files.filter(item => item.id !== id)) }}/>)}
      </div>}
      <div className="composer-tools email-tools">
        <AttachmentPicker relay addFiles={addFiles} disabled={busy}/>
        <span className="composer-divider" aria-hidden="true"/>
        {emoji.button}
        <small>{!enabled ? 'Sending requires a connected work account.' :
          !account ? lookupError || 'Checking workspace email…' : account.connected ? labels[account.connected] : 'Connect your work account to send email.'}</small>
        <IconButton label="Send email" icon={Send} type="submit" disabled={!sendable || busy}
          aria-keyshortcuts={emailKey}/>
      </div>
    </form>
    {account && !account.connected && <form className="provider-links" method="post" action="/api/mail/connect"
      target="_blank" rel="noopener">
      <input type="hidden" name="userId" value={userId}/>
      {account.providers.map(provider => <Button key={provider} type="submit" variant="outline" name="provider"
        value={provider}>Connect {labels[provider]}</Button>)}
    </form>}
    {error && <span role="alert">{error}</span>}
    {status && <span role="status">{status}</span>}
  </section>
}
