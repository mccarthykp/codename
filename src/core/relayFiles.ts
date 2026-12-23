import { attachmentName } from './messages.js'
import { repository } from './repository.js'
import { relayFileLimits, type Notice } from './types.js'

export type RelayFile = {id:string; file:File}
type Chat = Extract<Notice, {kind:'chat'}>

// The demo shares one origin and workspace across tabs. Keep binary data out of
// the notification snapshot and scope each random file ID to its participants.
const store = 'files'
function open(database:string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(store)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transaction<T>(mode: IDBTransactionMode, work: (files:IDBObjectStore) => IDBRequest<T>[],
  database = 'codename.relay.files') {
  const db = await open(database).catch(() => { throw new Error('Allow browser storage to use attachments.') })
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(store, mode)
      tx.onabort = () => reject(tx.error)
      try {
        const requests = work(tx.objectStore(store))
        tx.oncomplete = () => resolve(requests.map(request => request.result))
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } catch (cause) {
    throw new Error('Could not access attachment storage. Check available space and site permissions.', {cause})
  } finally {
    db.close()
  }
}

export function validateRelayFiles(files: readonly RelayFile[]) {
  if (files.length > relayFileLimits.count) throw new Error('Attach up to ' + relayFileLimits.count + ' files at a time.')
  if (files.some(({file}) => attachmentName(file.name) !== file.name)) {
    throw new Error('Rename the attachment to remove path separators or control characters.')
  }
  if (files.reduce((sum, item) => sum + item.file.size, 0) > relayFileLimits.bytes) {
    throw new Error('Attach up to ' + relayFileLimits.bytes / (1024 * 1024) + ' MB per message.')
  }
}

type StoredFile = File | {bytes:ArrayBuffer; name:string; type:string}
let needsBytes = false

async function storeFiles(files:readonly RelayFile[], write:(records:StoredFile[]) => Promise<unknown>) {
  if (!needsBytes) {
    try {
      await write(files.map(item => item.file))
      return
    } catch (error) {
      // Private WebKit contexts can store buffers but reject File and Blob
      // objects. The failed transaction was atomic. Don't retry quota errors.
      const cause = error instanceof Error && error.cause
      if (!(cause instanceof DOMException && (cause.name === 'UnknownError' || cause.name === 'DataCloneError'))) throw error
    }
  }
  const records = await Promise.all(files.map(async ({file}) => ({
    bytes:await file.arrayBuffer(), name:file.name, type:file.type,
  })))
  await write(records)
  needsBytes = true
}

function restoreFile(file:StoredFile) {
  return file instanceof File ? file : new File([file.bytes], file.name, {type:file.type})
}

// A draft is never a received attachment. Keep its files out of the delivery
// database and only write new files, even when the user edits a large draft.
const drafts = 'codename.relay.draft-files'
export function saveDraftFiles(key:string, files:RelayFile[]) {
  return storeFiles(files, records => transaction('readwrite', store =>
    records.map((file,i) => store.put(file,[key,files[i].id])), drafts))
}

export function removeDraftFiles(key:string, ids:string[]) {
  return transaction('readwrite', store => ids.map(id => store.delete([key,id])), drafts)
}

export async function readDraftFiles(key:string, ids:string[]) {
  const records = await transaction<StoredFile | undefined>('readonly',
    store => ids.map(id => store.get([key,id])), drafts)
  const files = records.map((record,i) => {
    if (!record) throw new Error('Draft attachment unavailable.')
    return {id:ids[i], file:restoreFile(record)}
  })
  validateRelayFiles(files)
  return files
}

export async function sendRelayMessage(sender:string, recipientId:string, message:string, files:readonly RelayFile[], replyTo?:string) {
  const command = {type:'sendMessage' as const, recipientId, message, replyTo}
  if (!files.length) return repository.execute(sender, command)
  validateRelayFiles(files)
  const attachments = files.map(item => item.id)
  // Commit blobs before publishing the message to other tabs. A failed write,
  // including a membership change during the save, must not leave staged files.
  await storeFiles(files, records => transaction('readwrite', store =>
    records.map((file, i) => store.add(file, [sender, recipientId, files[i].id]))))
  try {
    await repository.execute(sender, {...command, attachments})
  } catch (error) {
    await transaction('readwrite', store => attachments.map(id => store.delete([sender, recipientId, id])))
    throw error
  }
}

// Feed entries can be projected for a particular viewer. Resolve participants
// and original IndexedDB keys from the stored message, never from UI fields.
function storedChat(viewer:string, id:string) {
  const state = repository.getSnapshot()
  if (!Array.isArray(state.grants[viewer])) return
  const row = state.notifications.find(item => item.id === id)
  if (row?.kind !== 'chat') return
  if (row.groupId && !row.participants?.includes(viewer)) {
    const copy = state.leftChats?.[viewer]?.find(item => item.id === id && item.groupId === row.groupId)
    // Original storage keys survive deletion, including legacy direct-chat keys.
    return copy && !copy.deleted ? {...copy, userId:row.userId} : undefined
  }
  if (row.deleted || !row.groupId && viewer !== row.userId && viewer !== row.senderId) return
  return row
}

// The live message and every frozen copy share one set of files. Only delete
// blobs once a deleted message has disappeared from the last saved history.
async function releaseFiles(candidates:Chat[]) {
  if (!candidates.length) return
  const {leftChats, notifications} = repository.getSnapshot()
  const unused = new Map(candidates.map(row => [row.id,row.attachments]))
  for (const history of Object.values(leftChats ?? {})) {
    for (const row of history ?? []) if (row.attachments?.length) unused.delete(row.id)
    if (!unused.size) return
  }
  const keys:string[][] = []
  for (const row of notifications) {
    if (row.kind !== 'chat' || !row.deleted) continue
    for (const id of unused.get(row.id) ?? []) keys.push([row.senderId,row.userId,id])
  }
  if (keys.length) await transaction('readwrite', store => keys.map(key => store.delete(key)))
}

export async function addRelayMember(user:string, groupId:string, memberId:string) {
  const previous = repository.getSnapshot().leftChats?.[memberId]
  await repository.execute(user,{type:'addChatMember',groupId,memberId})
  if (previous) await releaseFiles(previous.filter(row => row.groupId === groupId && row.attachments?.length))
}

export async function deleteRelayMessage(sender:string, entry:Chat) {
  const original = storedChat(sender, entry.id)
  await repository.execute(sender, {type:'deleteMessage',messageId:entry.id})
  if (original?.attachments?.length) await releaseFiles([original])
}

export async function readRelayFiles(viewer:string, entry:Pick<Chat, 'id'>) {
  const original = storedChat(viewer, entry.id)
  if (!original?.attachments?.length || original.attachments.length > relayFileLimits.count) return []
  const {userId, senderId, attachments} = original
  const files = await transaction<StoredFile | undefined>('readonly', store =>
    attachments.map(id => store.get([senderId, userId, id])))
  // Deletion or rejoining in another tab can change access during the read.
  if (!storedChat(viewer, entry.id)) return []
  return files.map(file => file && restoreFile(file))
}
