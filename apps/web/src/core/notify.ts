import { can, workspaceUsers } from './access.js'
import { newId } from './ids.js'
import type { DemoState, NoticeTarget, Permission } from './types.js'

export function notify(state: DemoState, userId: string, message: string, createdAt: string, target: NoticeTarget = {kind: 'profile'}) {
  if (!state.grants[userId] && !(target.kind === 'chat' && target.groupId === userId)) return
  // Removing a submission must never recycle its link or collide with a surviving notice.
  const id = 'notice-' + newId()
  state.notifications.unshift({ id, userId, message, createdAt, ...target, read: false })
}

export function notifyTeam(state: DemoState, permission: Permission, message: string, at: string, target: NoticeTarget, exceptUserId?: string) {
  for (const user of workspaceUsers(state)) {
    if (user.id !== exceptUserId && can(state, user.id, permission, Date.parse(at))) notify(state, user.id, message, at, target)
  }
}
