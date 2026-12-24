import { workspace } from './workspace'
import { newId } from '../../core/ids'
import {threadSettings, type ThreadChange} from './threadSettings'
import {repository, type Notice} from '../../core'
import {addRelayMember, deleteRelayMessage, readRelayFiles, sendRelayMessage, validateRelayFiles, type RelayFile} from '../../core/relayFiles'

// Static previews stay local. A connected build must never fall back to
// browser writes if the verified session or the service goes away.
type Chat = Extract<Notice,{kind:'chat'}>
type RecordOnWire = Omit<Chat,'kind'|'reactions'> & {
  version:number
  sequence:number
  reactions?:{emoji:string; users:string[]}[]
}
type Stored = Chat & {sequence:number; version:number; sentAt:number}
type Dated = Pick<Notice,'createdAt'> & {sentAt?:number; sequence?:number}

// Receipt and reaction versions change independently of the creation order.
export function newestFirst(a:Dated, b:Dated) {
  return (b.sentAt ?? Date.parse(b.createdAt)) - (a.sentAt ?? Date.parse(a.createdAt)) ||
    (b.sequence ?? 0) - (a.sequence ?? 0)
}

export function mergeNewest<T extends Notice>(existing:T[], added:T[]) {
  if (!added.length) return existing
  if (!existing.length) return added
  const result:T[] = []
  let i = 0
  for (const row of existing) {
    while (i < added.length && newestFirst(added[i],row) < 0) result.push(added[i++])
    result.push(row)
  }
  while (i < added.length) result.push(added[i++])
  return result
}

const listeners = new Set<() => void>()
const history = new WeakSet<Notice>()
const empty: Notice[] = []
const emit = () => { for (const listener of listeners) listener() }
export const restored = (item:Notice) => history.has(item)

export function subscribeRelay(listener:() => void) {
  const unsubscribe = repository.subscribe(listener)
  listeners.add(listener)
  return () => { listeners.delete(listener); unsubscribe() }
}

class Connection {
  private controller = new AbortController()
  private socket?: WebSocket
  private after: number[] = []
  private records = new Map<string,Stored>()
  private timer = 0
  private retry = 0
  private loaded = false
  private stopped = false
  private query: string
  messages: Stored[] = []
  status = 'Connecting to Relay…'

  constructor(readonly userId:string, readonly workspaceId:string) {
    this.query = '?' + new URLSearchParams({userId, workspaceId})
    void this.start()
  }

  private async start() {
    try {
      const response = await fetch('/api/relay/session' + this.query, {
        signal:AbortSignal.any([this.controller.signal, AbortSignal.timeout(12000)]), cache:'no-store', redirect:'error',
      })
      if ([401,403].includes(response.status)) return this.expire()
      if (!response.ok) throw new Error()
      const session = await response.json()
      if (this.stopped) return
      if (session.workspaceId !== this.workspaceId || session.userId !== this.userId || !Number.isInteger(session.shards) ||
          session.shards < 1 || session.shards > 128 || this.after.length && session.shards !== this.after.length) return this.expire()
      if (!this.after.length) this.after = Array(session.shards).fill(0)
      const url = new URL('/api/relay/events' + this.query,location.origin)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('after',this.after.join(','))
      const socket = this.socket = new WebSocket(url)
      let ready = false
      const watchProgress = () => {
        clearTimeout(this.timer)
        this.timer = window.setTimeout(() => socket.close(),15000)
      }
      watchProgress()
      socket.onmessage = event => {
        if (this.stopped || socket !== this.socket) return
        try {
          const frame = JSON.parse(event.data)
          if (frame.type === 'threads') {
            if (preferences(this.userId).merge(frame.settings) && this.loaded) emit()
          } else if (frame.type === 'ready') {
            ready = true
            clearTimeout(this.timer)
            this.retry = 0
            this.status = ''
            if (!this.loaded) {
              this.messages = Array.from(this.records.values()).sort(newestFirst)
              this.loaded = true
              emit()
            }
          } else if (frame.type === 'changes') {
            if (!ready) watchProgress()
            this.merge(frame.shard,frame.items)
          }
        } catch { socket.close() }
      }
      socket.onclose = event => {
        clearTimeout(this.timer)
        if (this.stopped) return
        if (event.code === 1008) this.expire()
        else this.reconnect()
      }
    } catch { this.reconnect() }
  }

  private merge(shard:number, items:RecordOnWire[]) {
    if (!Number.isInteger(shard) || this.after[shard] === undefined || !Array.isArray(items)) throw new Error()
    const arrivals:Stored[] = []
    let updated = false
    for (const item of items) {
      if (item.senderId !== this.userId && item.userId !== this.userId || !Number.isSafeInteger(item.version)) throw new Error()
      if (item.version <= this.after[shard]) continue
      const previous = this.records.get(item.id)
      const reaction = item.reactions
      const msg:Stored = {...item,kind:'chat',sentAt:Date.parse(item.createdAt),
        // A receipt or reaction never changes the attachment list. Retain
        // its identity so readers don't fetch each file again.
        attachments:item.deleted ? undefined : previous?.attachments ?? item.attachments,
        reactions:reaction?.length ? Object.fromEntries(reaction.map(r => [r.emoji,r.users])) : undefined}
      if (!this.loaded) history.add(msg)
      else if (previous) updated = true
      else arrivals.push(msg)
      this.records.set(msg.id,msg)
      this.after[shard] = msg.version
    }
    if (!this.loaded || (!updated && !arrivals.length)) return
    // Copy only the index on updates. Merge a replay batch in one pass,
    // even when an offline change belongs partway through existing history.
    const current = updated ? this.messages.map(row => this.records.get(row.id)!) : this.messages
    this.messages = mergeNewest(current,arrivals.sort(newestFirst))
    emit()
  }

  private reconnect() {
    if (this.stopped) return
    const delay = Math.min(30000,500*2**Math.min(this.retry++,6))
    this.timer = window.setTimeout(() => void this.start(),delay*(0.75 + Math.random()/2))
    if (!this.loaded) this.status = 'Reconnecting to Relay…'
    emit()
  }

  private expire() {
    this.status = 'Sign in to the matching workspace account to open Relay.'
    this.stop()
    emit()
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.controller.abort()
    this.socket?.close()
    this.records.clear()
    this.messages = []
  }

  async command(data:object, files:readonly RelayFile[] = []) {
    if (!this.loaded || this.stopped || this.socket?.readyState !== WebSocket.OPEN) {
      throw new Error('Relay is offline. Try again after reconnecting.')
    }
    const command = JSON.stringify({...data,id:newId()})
    const body = new FormData()
    if (files.length) {
      body.append('command',command)
      for (const item of files) body.append('file',item.file)
    }
    // Reuse the exact command ID on a lost acknowledgement. Only a durable
    // commit succeeds. The socket, including replay, owns the rendered copy.
    for (let attempt=0; attempt<2; attempt++) {
      let response:Response
      try {
        response = await fetch('/api/relay/commands'+this.query,{
          method:'POST',redirect:'error',body:files.length ? body : command,
          headers:files.length ? undefined : {'Content-Type':'application/json'},
          signal:AbortSignal.any([this.controller.signal,AbortSignal.timeout(files.length ? 60000 : 15000)]),
        })
        if (response.status === 200) {
          if (!('action' in data) || data.action !== 'create') return
          const {id} = await response.json()
          if (typeof id === 'string' && id.startsWith('group:')) return id
          continue
        }
      } catch { if (!this.stopped) continue; break }
      if (response.status === 401) this.expire()
      if (response.status < 500) throw new Error('This Relay action is unavailable. Check your access and message.')
    }
    throw new Error('Relay could not confirm this change. Check the conversation before retrying.')
  }

  async changeThread(change:ThreadChange) {
    const response = await fetch('/api/relay/threads'+this.query,{
      method:'PUT', redirect:'error', headers:{'Content-Type':'application/json'}, body:JSON.stringify(change),
      signal:AbortSignal.any([this.controller.signal,AbortSignal.timeout(15000)]),
    })
    if (response.status === 401) this.expire()
    if (!response.ok) throw new Error('Could not update this conversation. Try again.')
    const next = await response.json()
    if (!this.stopped && preferences(this.userId).merge(next)) emit()
  }

  async read(ids:string[]) {
    const groups = new Map<string,string[]>()
    for (const id of ids) {
      const row = this.records.get(id)
      if (!row || row.userId !== this.userId) throw new Error('Message unavailable.')
      const peer = row.groupId ?? row.senderId
      const batch = groups.get(peer) ?? []
      batch.push(id)
      groups.set(peer,batch)
    }
    for (const [peer,list] of groups) {
      for (let i=0;i<list.length;i+=100) await this.command({action:'read',peer,targets:list.slice(i,i+100)})
    }
  }

  async file(id:string) {
    const response = await fetch('/api/relay/files/'+encodeURIComponent(id)+this.query,{
      cache:'no-store',redirect:'error',signal:this.controller.signal,
    })
    if (!response.ok) return undefined
    const name = decodeURIComponent(response.headers.get('X-Relay-Name') || 'attachment')
    const type = response.headers.get('X-Relay-Type') || 'application/octet-stream'
    return new File([await response.blob()],name,{type})
  }
}

let current:Connection | undefined
function connection(user:string) {
  if (!current || current.userId !== user) throw new Error('Relay session unavailable.')
  return current
}

const accounts = new Map<string,ReturnType<typeof threadSettings>>()
export function preferences(user:string) {
  let settings = accounts.get(user)
  if (!settings) {
    settings = threadSettings(user)
    accounts.set(user,settings)
  }
  return settings
}

export async function changeThread(user:string, change:ThreadChange) {
  if (workspace) return connection(user).changeThread(change)
  preferences(user).local(change)
  emit()
}

export function startRelay(user:string) {
  const unwatch = preferences(user).watch(emit)
  const cleanup = () => {
    unwatch()
    accounts.delete(user)
  }
  const workspaceId = workspace
  if (!workspaceId) return cleanup
  const start = () => {
    current = new Connection(user,workspaceId)
    emit()
  }
  const stop = () => { current?.stop(); current = undefined }
  start()
  window.addEventListener('pagehide',stop)
  window.addEventListener('pageshow',restore)
  function restore(event:PageTransitionEvent) { if (event.persisted) start() }
  return () => {
    cleanup()
    window.removeEventListener('pagehide',stop)
    window.removeEventListener('pageshow',restore)
    stop()
  }
}

export const connectionStatus = () => workspace ? current?.status ?? 'Connecting to Relay…' : ''
export const connectedMessages = (user:string) => !workspace ? undefined :
  user === current?.userId ? current.messages : empty

export async function createChatGroup(user:string, memberIds:string[]) {
  if (workspace) {
    const id = await connection(user).command({action:'create',memberIds})
    if (!id) throw new Error('Could not create the group.')
    return id
  }
  const groupId = 'group:' + newId()
  await repository.execute(user,{type:'createChatGroup',groupId,memberIds})
  return groupId
}

export type GroupChange = {action:'add'; memberId:string} | {action:'rename'; message:string} | {action:'leave'} | {action:'remove'; memberId:string}

export async function changeGroup(user:string, groupId:string, change:GroupChange) {
  if (workspace) return connection(user).command({...change,peer:groupId})
  switch (change.action) {
    case 'add': return addRelayMember(user,groupId,change.memberId)
    case 'rename': return repository.execute(user,{type:'renameChat',groupId,name:change.message})
    case 'leave': return repository.execute(user,{type:'leaveChat',groupId})
    case 'remove': return repository.execute(user,{type:'removeChatMember',groupId,memberId:change.memberId})
  }
}

export async function sendChat(user:string,peer:string,message:string,files:readonly RelayFile[],replyTo?:string) {
  if (!workspace) return sendRelayMessage(user,peer,message,files,replyTo)
  validateRelayFiles(files)
  await connection(user).command({action:'send',peer,message,replyTo},files)
}

export async function filesFor(user:string,entry:Pick<Chat,'id'|'userId'|'senderId'|'attachments'>) {
  if (!workspace) return readRelayFiles(user,entry)
  const session = connection(user)
  return Promise.all((entry.attachments ?? []).map(id => session.file(id)))
}

export async function changeChat(user:string,entry:Chat,action:'edit'|'delete',message?:string) {
  if (entry.senderId !== user || entry.deleted) throw new Error('Only the sender can change this message.')
  if (workspace) return connection(user).command({action,peer:entry.groupId ?? entry.userId,targets:[entry.id],message})
  if (action === 'delete') return deleteRelayMessage(user,entry)
  await repository.execute(user,{type:'editMessage',messageId:entry.id,message:message ?? ''})
}

export async function reactTo(user:string,entry:Chat,emoji:string) {
  if (!workspace) return repository.execute(user,{type:'toggleReaction',messageId:entry.id,emoji})
  const peer = entry.groupId ?? (user === entry.userId ? entry.senderId : entry.userId)
  await connection(user).command({action:'react',peer,targets:[entry.id],emoji})
}

export async function markNotices(user:string,ids:string[]) {
  const local = workspace ? ids.filter(id => !id.startsWith('rl-')) : ids
  if (local.length) await repository.execute(user,{type:'readMany',notificationIds:local})
  if (local.length !== ids.length) await connection(user).read(ids.filter(id => id.startsWith('rl-')))
}
