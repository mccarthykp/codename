import { createDefaultRoles, findRole, rolePermissions, seedUsers } from './access.js'
import { createSeed } from './seed.js'
import { applyCommand } from './workflow.js'
import { normalizeAccent } from './accent.js'
import { enabledEfforts, normalizeWorkspaceModel } from './agent.js'
import { modelPermissions, type DemoRepository, type DemoState, type Permission } from './types.js'

export const STORAGE_KEY = 'forgeworks.procurement.v1'

/** All ports are replaceable. A transaction serializes the complete read, check and write. */
export interface StoragePort {
  read(): string | null
  write(value: string): void
  exclusive(job: () => void): Promise<void>
  onChange(notify: () => void): void
}

function restoreModelSettings(state: DemoState) {
  if (!Array.isArray(state.skills)) state.skills = []
  if (state.skillCandidates !== undefined) {
    state.skillCandidates = Array.isArray(state.skillCandidates)
      ? state.skillCandidates.filter(item => typeof item?.id === 'string' && typeof item.name === 'string' &&
        typeof item.instructions === 'string' && Array.isArray(item.enabledFor) && Number.isInteger(item.revision))
      : []
  }
  if (state.workspaceSkills !== undefined) {
    state.workspaceSkills = Array.isArray(state.workspaceSkills)
      ? state.workspaceSkills.filter(item => typeof item?.id === 'string' && typeof item.name === 'string' && typeof item.description === 'string')
      : []
  }
  if (state.workspaceModel === undefined) {
    // Only migrate pre-model workspaces. Subsequent edits, including revocations,
    // must survive a reload even when the admin removes the configuration.
    for (const role of state.defaultRoles) {
      role.permissions = [...new Set([...role.permissions, ...modelPermissions])]
    }
    for (const user of state.users) {
      const grants = state.grants[user.id]
      if (!grants) continue
      if (user.role === 'admin' && grants.includes('admin')) {
        state.grants[user.id] = [...new Set([...grants, ...modelPermissions])]
      } else if (seedUsers.some(seed => seed.id === user.id && seed.role === user.role) && !grants.includes('codenameModel')) {
        grants.push('codenameModel')
      }
    }
    state.workspaceModel = null
  } else if (state.workspaceModel !== null) {
    // A bad provider record must not discard other workspace data.
    try {
      const config = state.workspaceModel
      // Before the model picker each workspace saved a single text field.
      state.workspaceModel = normalizeWorkspaceModel(!config.models && 'model' in config && typeof config.model === 'string'
        ? {...config, models:[config.model]} : config)
    } catch { state.workspaceModel = null }
  }
  const levels = state.workspaceModel && enabledEfforts(state.workspaceModel)
  state.agentEffortChoices = Object.fromEntries(Object.entries(state.agentEffortChoices ?? {})
    .filter(([user, effort]) => state.grants[user] && effort && levels?.includes(effort)))
  const enabled = state.workspaceModel?.models
  state.agentModelChoices = Object.fromEntries(Object.entries(state.agentModelChoices ?? {})
    .filter(([user, id]) => state.grants[user] && id && enabled?.includes(id)))
}

function decode(raw: string | null): {state: DemoState; migrated?: string} {
  if (raw === null) return {state: createSeed()}
  try {
    const state = JSON.parse(raw)
    if ((state?.version === 1 || state?.version === 2) && state.grants &&
      ['orders', 'notifications', 'financing', 'preferred'].every(key => Array.isArray(state[key]))) {
      let migrated: string | undefined
      if (state.version === 1) {
        // Reset only pre-update conversations and notices, across every profile.
        // Save the original workspace fields before normalizing them for the UI.
        state.version = 2
        state.agentChats = []
        state.notifications = []
        migrated = JSON.stringify(state)
      }
      if (!Array.isArray(state.agentChats)) throw new Error('Invalid chat history.')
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
        // Drop retired permissions from older snapshots before applying current grants.
        const current = (permission:Permission) => rolePermissions.admin.includes(permission)
        for (const role of [...state.customRoles, ...state.defaultRoles]) role.permissions = role.permissions.filter(current)
        for (const id of Object.keys(state.grants)) state.grants[id] = state.grants[id]?.filter(current)
        if (state.delegation) state.delegation.permissions = state.delegation.permissions.filter(current)
        restoreModelSettings(state)
        // Only the fixed admin role inherits new permissions in saved demos.
        for (const user of state.users) {
          const saved = state.grants[user.id]
          if (user.role === 'admin' && saved?.includes('admin')) {
            if (!saved.includes('agent.modules.draft')) saved.push('agent.modules.draft')
          }
        }
        return {state, migrated}
      }
    }
  } catch {
    // Preserve unreadable data so that a failed load never overwrites the workspace.
  }
  throw new Error('The saved demo could not be read. Clear this site’s demo storage to start again.')
}

// Storage and commands return fresh JSON trees. Preserve identities of matching
// records and branches so subscribers can compare their inputs by reference.
// Only write to the unpublished tree, never to a previous snapshot.
function shareUnchanged<T>(before: T, next: T): T {
  if (before === next || !before || !next || typeof before !== 'object' || typeof next !== 'object') return next
  if (Array.isArray(next)) {
    if (!Array.isArray(before)) return next
    let unchanged = before.length === next.length
    let records: Map<string, unknown> | undefined
    for (let i = 0; i < next.length; i++) {
      const row = next[i]
      let previous = before[i]
      if (typeof row?.id === 'string' && row.id !== previous?.id) {
        // New orders and notices are prepended. Reuse the rows they displaced.
        records ??= new Map(before.map(item => [item?.id, item]))
        previous = records.get(row.id)
      }
      next[i] = shareUnchanged(previous, row)
      if (next[i] !== before[i]) unchanged = false
    }
    return unchanged ? before : next
  }
  if (Array.isArray(before)) return next
  const keys = Object.keys(next) as (keyof T)[]
  let unchanged = Object.keys(before).length === keys.length
  for (const key of keys) {
    if (!Object.hasOwn(before, key)) {
      unchanged = false
      continue
    }
    next[key] = shareUnchanged(before[key], next[key])
    if (next[key] !== before[key]) unchanged = false
  }
  return unchanged ? before : next
}

export function createRepository(storage: StoragePort): DemoRepository {
  const listeners = new Set<() => void>()
  let snapshot = createSeed()
  let previous: string | null | undefined
  const publish = (raw: string | null, state: DemoState) => {
    const shared = previous === undefined ? state : shareUnchanged(snapshot, state)
    previous = raw
    if (snapshot === shared) return
    snapshot = shared
    for (const listener of listeners) listener()
  }
  const refresh = () => {
    try {
      const raw = storage.read()
      if (raw === previous) return
      const {state, migrated} = decode(raw)
      publish(raw, state)
      if (migrated) {
        // A concurrent tab may already have migrated and recorded new activity.
        void storage.exclusive(() => {
          if (storage.read() !== raw) {
            refresh()
            return
          }
          storage.write(migrated)
          previous = migrated
        }).catch(() => {
          // Keep the reset visible. The next successful command persists it.
        })
      }
    } catch {
      // Keep the last readable snapshot. Commands surface the failure to the user.
    }
  }
  storage.onChange(refresh)
  refresh()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      // The storage listener keeps the shared snapshot current. Recheck on
      // the first subscription after a gap, not once per mounted control.
      listeners.add(listener)
      if (listeners.size === 1) refresh()
      return () => { listeners.delete(listener) }
    },
    execute: (userId, command) => storage.exclusive(() => {
      // Recheck storage under the lock, including writes from other tabs.
      const latest = storage.read()
      const current = latest === previous ? snapshot : decode(latest).state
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
