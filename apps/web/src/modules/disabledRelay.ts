import { repository } from '../core'
import type * as Feed from './relay/feed'

// The notification bell and account preferences are independent of chat.
// Observe the local repository and never open a network connection.
export const subscribeRelay: typeof Feed.subscribeRelay = repository.subscribe
export const markNotices: typeof Feed.markNotices = (userId, notificationIds) =>
  repository.execute(userId, {type: 'readMany', notificationIds})
export const startRelay = () => undefined
export const restored: typeof Feed.restored = () => false
export const useMuted: typeof Feed.useMuted = () => restored
export const createRelayFeed: typeof Feed.createRelayFeed = () => {
  throw new Error('This module is unavailable.')
}
export const relayBindings = () => undefined
export const Relay = () => null
export const RelayPreferences = () => null
