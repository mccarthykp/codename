import { createDefaultRoles, findRole, seedUsers } from './access.js'
import { createSeed } from './seed.js'
import { applyCommand } from './workflow.js'
import { normalizeAccent } from './accent.js'
import { normalizeWorkspaceModel } from './agent.js'
import { agentPermissions, type DemoRepository, type DemoState } from './types.js'

export const STORAGE_KEY = 'forgeworks.procurement.v1'

/** All ports are replaceable. A transaction serializes the complete read, check and write. */
export interface StoragePort {
  read(): string | null
  write(value: string): void
  exclusive(job: () => void): Promise<void>
  onChange(notify: () => void): void
}

function restoreModelSettings(state: DemoState) {
  if (state.workspaceModel === undefined) {
    // Only migrate pre-model workspaces. Subsequent edits, including revocations,
    // must survive a reload even when the admin removes the configuration.
    for (const role of state.defaultRoles) {
      role.permissions = [...new Set([...role.permissions, ...agentPermissions])]
    }
    for (const user of state.users) {
      const grants = state.grants[user.id]
      if (!grants) continue
      if (user.role === 'admin' && grants.includes('admin')) {
        state.grants[user.id] = [...new Set([...grants, ...agentPermissions])]
      } else if (seedUsers.some(seed => seed.id === user.id && seed.role === user.role) && !grants.includes('codenameModel')) {
        grants.push('codenameModel')
      }
    }
    state.workspaceModel = null
  } else if (state.workspaceModel !== null) {
    // A bad provider record must not discard other workspace data.
    try { state.workspaceModel = normalizeWorkspaceModel(state.workspaceModel) }
    catch { state.workspaceModel = null }
  }
}

function decode(raw: string | null): DemoState {
  if (raw === null) return createSeed()
  try {
    const state = JSON.parse(raw)
    if (state?.version === 1 && state.grants && ['orders', 'notifications', 'financing', 'preferred'].every(key => Array.isArray(state[key]))) {
      // Existing workspaces predate configurable accents.
      state.accent = normalizeAccent(state.accent) ?? 'Neutral'
      // Prior demo snapshots stored only the text and an optional order reference.
      for (const notice of state.notifications) {
        if (notice.kind) continue
        if (notice.orderId) {
          notice.kind = notice.message === notice.orderId + ' is ready for finance review.' ? 'review' : 'order'
        } else {
          const request = state.financing.find((row: {id: string}) => notice.message.startsWith(row.id + ' '))
          notice.kind = request ? 'financing' : 'profile'
          if (request) notice.financingId = request.id
        }
      }
      // Earlier delegations granted workspace management only.
      if (state.delegation) {
        state.delegation.permissions ??= ['admin']
        state.delegation.revision ??= 0
      }
      // Existing v1 snapshots used a fixed directory with membership stored in grants.
      if (state.users === undefined) state.users = structuredClone(seedUsers)
      if (state.customRoles === undefined) state.customRoles = []
      // Older snapshots stored only the IDs of deleted defaults.
      if (state.defaultRoles === undefined) {
        const removed = state.removedDefaultRoles ?? []
        if (!Array.isArray(removed)) throw new Error('Invalid role list.')
        state.defaultRoles = createDefaultRoles().filter(role => !removed.includes(role.id))
        delete state.removedDefaultRoles
      }
      if (Array.isArray(state.users) && state.users.length && Array.isArray(state.customRoles) && Array.isArray(state.defaultRoles)) {
        // Older snapshots saved the former built-in role names on each profile.
        for (const user of state.users) user.title = findRole(state, user.role)?.name ?? user.title
        restoreModelSettings(state)
        return state as DemoState
      }
    }
  } catch {
    // Preserve unreadable data so that a failed load never overwrites the workspace.
  }
  throw new Error('The saved demo could not be read. Clear this site’s demo storage to start again.')
}

export function createRepository(storage: StoragePort): DemoRepository {
  const listeners = new Set<() => void>()
  let snapshot = createSeed()
  let previous: string | null | undefined
  const publish = (raw: string | null, state: DemoState) => {
    previous = raw
    snapshot = state
    for (const listener of listeners) listener()
  }
  const refresh = () => {
    try {
      const raw = storage.read()
      if (raw !== previous) publish(raw, decode(raw))
    } catch {
      // Keep the last readable snapshot. Commands surface the failure to the user.
    }
  }
  storage.onChange(refresh)
  refresh()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      refresh()
      return () => { listeners.delete(listener) }
    },
    execute: (userId, command) => storage.exclusive(() => {
      const current = decode(storage.read())
      const next = applyCommand(current, userId, command)
      const raw = JSON.stringify(next)
      storage.write(raw)
      publish(raw, next)
    }),
  }
}

export const repository = createRepository({
  read: () => typeof window === 'undefined' ? null : window.localStorage.getItem(STORAGE_KEY),
  write: value => window.localStorage.setItem(STORAGE_KEY, value),
  async exclusive(job) {
    if (typeof navigator === 'undefined' || !navigator.locks) {
      throw new Error('Open the demo on localhost or HTTPS in a browser with Web Locks support to save changes.')
    }
    await navigator.locks.request(STORAGE_KEY, job)
  },
  onChange(notify) {
    if (typeof window === 'undefined') return
    window.addEventListener('storage', event => {
      if (event.key === STORAGE_KEY || event.key === null) notify()
    })
  },
})
