import { useCallback, useSyncExternalStore } from 'react'
import { isMessage, isSentMessage, repository, type Message, type Notice } from '../../core'
import { threadPeer, type ThreadFlags } from './threadSettings'
import { connectedMessages, mergeNewest, newestFirst, preferences, subscribeRelay } from './relayClient'

export { markNotices, restored, startRelay, subscribeRelay } from './relayClient'

export function useMuted(userId: string) {
  const flags = useSyncExternalStore(subscribeRelay, preferences(userId).get)
  return useCallback((notice: Notice) => isMessage(notice) && flags.get(threadPeer(notice))?.muted, [flags])
}

// Project the same stored events into independent inboxes, including existing demos.
// Only the single mobile banner needs both channels in arrival order.
export function createRelayFeed(userId: string, channel: 'messages' | 'all', visible: (notice: Notice) => boolean) {
  // Project the shared group record for this viewer without mutating the
  // stored recipient, which also owns the original attachment keys.
  const projections = new WeakMap<Notice, Notice>()
  function forViewer(entry:Notice):Notice {
    if (entry.kind !== 'chat' || !entry.groupId || entry.senderId === userId || !entry.participants?.includes(userId)) return entry
    const cached = projections.get(entry)
    if (cached) return cached
    // Older demo groups only recorded the inviter as a reader on additions.
    const projected = {...entry,userId,read:!!entry.deleted || entry.addedId !== undefined || !!entry.readBy?.includes(userId)}
    projections.set(entry,projected)
    return projected
  }
  let source: Notice[] | undefined
  let previous: Notice[] | undefined
  let settings:Map<string,ThreadFlags> | undefined
  let count = 0
  let feed: {items: Notice[]; unread: Notice[]; sent: Message[]} = {items: [], unread: [], sent: []}
  function read() {
    const {notifications, leftChats} = repository.getSnapshot()
    const remote = connectedMessages(userId)
    // Connected history and demo departure snapshots are already projected for this viewer.
    const history = remote ?? (channel === 'messages' ? leftChats?.[userId] : undefined)
    const flags = preferences(userId).get()
    if (notifications !== source || history !== previous || settings !== flags) {
      settings = flags
      source = notifications
      previous = history
      // Connected chat is memory-only and never enters demo persistence.
      // Keep stored skill history intact when the Agent module is absent.
      const local = notifications.filter(n => visible(n) && (n.kind === 'chat' && n.groupId ?
        n.senderId !== userId && n.participants?.includes(userId) : n.userId === userId) && (!remote || n.kind !== 'chat') &&
        (channel === 'all' || isMessage(n))).map(forViewer)
      const received = history?.length ?
        mergeNewest<Notice>(history.filter(n => n.userId === userId),local.sort(newestFirst)) : local
      const items = flags?.size ? received.filter(n => {
        const through = isMessage(n) && flags.get(threadPeer(n))?.cleared
        return !through || Date.parse(n.createdAt) > through
      }) : received
      const sent = channel === 'messages' ? notifications.filter((n): n is Message =>
        visible(n) && (!remote || n.kind !== 'chat') && isSentMessage(n,userId)) : []
      if (history && channel === 'messages') {
        for (const n of history) if (n.kind === 'chat' && n.senderId === userId) sent.push(n)
      }
      if (items.length !== feed.items.length || items.some((n, i) => n !== feed.items[i]) ||
          sent.length !== feed.sent.length || sent.some((n, i) => n !== feed.sent[i])) {
        feed = {items, unread: items.filter(n => !n.read), sent}
      }
      count = feed.unread.length
      if (flags?.size) {
        const actual = new Set(feed.unread.filter(isMessage).map(threadPeer))
        // A saved reminder can outlive membership in its conversation.
        let groups:Set<string> | undefined
        for (const [id,v] of flags) {
          if (!v.unread || actual.has(id)) continue
          if (id.startsWith('group:')) {
            groups ??= new Set((remote ?? notifications).flatMap(n =>
              n.kind === 'chat' && !n.left && n.groupId && n.participants?.includes(userId) ? [n.groupId] : []))
            if (!groups.has(id)) continue
          }
          count++
        }
      }
    }
    return feed
  }
  return {read, unreadCount: () => { read(); return count }}
}
