import { relayFileLimits } from '../core/types'
import { readDraftFiles, removeDraftFiles, saveDraftFiles, type RelayFile } from '../core/relayFiles'

export type RelayDraft = {value:string; files:RelayFile[]}
export type RelayDraftEditor = ReturnType<typeof editor>
type Draft = RelayDraft & {loading?:boolean; warning?:string}
const empty:Draft = {value:'', files:[]}
const storagePrefix = 'codename.relay.draft.v1.'
const storageWarning = 'This draft could not be saved on this device.'

// A thread draft lives only in the mounted Relay view. Only a main chat gets
// a storage key. The draft never goes into the shared workspace snapshot.
export function relayDrafts(user:string) {
  const workspace = import.meta.env.VITE_RELAY_WORKSPACE || null
  const drafts = new Map<string, RelayDraftEditor>()
  function get(peer:string, parent?:string) {
    const id = JSON.stringify([workspace,user,peer,parent])
    let item = drafts.get(id)
    if (!item) {
      item = editor(parent ? undefined : storagePrefix + id)
      drafts.set(id,item)
    }
    return item
  }

  // One listener for the entire list. The key includes both workspace and user.
  function watch() {
    function changed(event:StorageEvent) {
      if (!event.key?.startsWith(storagePrefix)) return
      drafts.get(event.key.slice(storagePrefix.length))?.receive(event.newValue)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }
  function clear(peer:string) {
    const primary = get(peer)
    primary.clear()
    for (const [id,item] of drafts) if (item !== primary && JSON.parse(id)[2] === peer) item.clear()
  }
  return {get, watch, clear}
}

function editor(key?:string) {
  let draft = empty
  let pending:string[] = []
  let saved:string | null = null
  let timer:number | undefined
  const listeners = new Set<() => void>()
  let mounted = false
  let restoring:string[] | undefined
  const publish = (next:Draft) => {
    draft = next
    listeners.forEach(listener => listener())
  }

  function receive(raw:string | null) {
    // Do not replace local edits that have not yet reached storage.
    if (!key || saved === raw || timer !== undefined || draft.warning === storageWarning) return
    let value = ''
    let ids:string[] = []
    if (raw) {
      try {
        const record = JSON.parse(raw)
        if (typeof record?.value !== 'string' || record.value.length > 8000) return
        value = record.value
        const files = record.files
        if (Array.isArray(files) && files.length <= relayFileLimits.count &&
          files.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)) &&
          new Set(files).size === files.length) ids = files
      } catch { return }
    }
    saved = raw
    const current = draft.loading ? pending : draft.files.map(item => item.id)
    if (ids.length === current.length && ids.every((id,i) => id === current[i])) {
      publish({...draft, value})
      return
    }
    pending = ids
    publish({value, files:[], loading:!!pending.length})
    if (mounted) restoreFiles()
  }

  if (key) {
    try { receive(localStorage.getItem(key)) }
    catch { /* Restricted storage must not prevent composing. */ }
  }

  function restoreFiles() {
    if (!key || !draft.loading || restoring === pending) return
    const ids = pending
    restoring = ids
    // A newer draft can arrive from another tab while this read is in flight.
    readDraftFiles(key,ids).then(files => {
      if (pending === ids) publish({...draft, files, loading:false})
    }, () => {
      if (pending === ids) publish({...draft, loading:false, warning:'Could not restore draft attachments. Attach them again before sending.'})
    })
  }

  function save() {
    if (!key) return
    clearTimeout(timer)
    timer = undefined
    const files = draft.loading ? pending : draft.files.map(item => item.id)
    try {
      if (draft.value || files.length) {
        const raw = JSON.stringify({value:draft.value, files})
        if (raw !== saved) localStorage.setItem(key,raw)
        saved = raw
      } else if (saved && localStorage.getItem(key) === saved) {
        // A send can finish after another tab has written a newer draft.
        localStorage.removeItem(key)
        saved = null
      }
    } catch {
      publish({...draft, warning:storageWarning})
    }
  }

  function flush() { if (timer !== undefined) save() }
  function hidden() { if (document.hidden) flush() }

  // Rows observe just the preview. Only opening the composer loads files or
  // registers page lifecycle handlers, regardless of the number of contacts.
  function preview() {
    const text = draft.value.trim()
    if (text) return text
    const count = draft.loading ? pending.length : draft.files.length
    return count === 0 ? '' : count === 1 ? 'Attachment' : count + ' attachments'
  }

  function observe(listener:() => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  function subscribe(listener:() => void) {
    const stop = observe(listener)
    if (key) {
      window.addEventListener('pagehide', flush)
      document.addEventListener('visibilitychange', hidden)
      mounted = true
      restoreFiles()
    }
    return () => {
      stop()
      if (!key) return
      mounted = false
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hidden)
      flush()
    }
  }

  function update(patch:Partial<Draft>) {
    const old = draft
    publish({...draft, ...patch})
    if (!key) return
    const changed = draft.files !== old.files
    if (changed) {
      const added = draft.files.filter(item => !old.files.includes(item))
      const removed = old.files.filter(item => !draft.files.includes(item)).map(item => item.id)
      if (added.length) void saveDraftFiles(key,added).then(async () => {
        // IndexedDB can finish writing after a fast removal or send.
        const discarded = added.filter(item => !draft.files.includes(item)).map(item => item.id)
        if (discarded.length) await removeDraftFiles(key,discarded)
      }).catch(() => {
        if (draft.files.some(item => added.includes(item))) publish({...draft, warning:storageWarning})
      })
      if (removed.length) void removeDraftFiles(key,removed).catch(() => publish({...draft, warning:storageWarning}))
    }
    if (changed || !draft.value || !mounted) save()
    else {
      clearTimeout(timer)
      timer = window.setTimeout(save,200)
    }
  }

  function sent(snapshot:Draft) {
    // A storage warning may change during delivery. Clear only the submitted
    // content, preserving any new work if the user has already moved on.
    if (draft.value === snapshot.value && draft.files === snapshot.files) update({...empty, warning:undefined})
  }
  function clear() {
    if (draft.loading && pending.length && key) void removeDraftFiles(key,pending).catch(() => {})
    pending = []
    update({...empty,warning:undefined,loading:false})
  }
  return {read:() => draft, subscribe, update, sent, observe, preview, receive, clear}
}
