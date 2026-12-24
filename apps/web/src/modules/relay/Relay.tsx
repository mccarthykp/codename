import { lazy, memo, Suspense, useSyncExternalStore } from 'react'
import type { SkillNoticeLink } from '../../core'
import { useNoticeActions, type InboxProps } from '../../shell/Inbox'
import { connectionStatus, subscribeRelay } from './relayClient'

// Keep file handling and the thread editor off the initial dashboard path.
const Messenger = lazy(() => import('./Messenger').then(
  module => ({default: module.Messenger}),
  () => ({default: () => <div role="alert" className="thread-empty">Couldn’t load Relay. Refresh and try again.</div>}),
))

export const Relay = memo(function Relay(props: InboxProps & {messageId: string; mobile: boolean; paneOpen:boolean; toolsHost:HTMLDivElement | null; openSkillNotice:(link:SkillNoticeLink)=>void}) {
  const {items, sent, unread} = useSyncExternalStore(subscribeRelay, props.feed.read)
  const {error, mark} = useNoticeActions(props)
  const status = useSyncExternalStore(subscribeRelay,connectionStatus)
  if (status) return <div role="status" className="thread-empty">{status}</div>
  return <Suspense fallback={<div role="status" className="thread-empty">Loading Relay…</div>}>
    <Messenger key={props.userId} unreadMessages={unread} paneOpen={props.paneOpen} toolsHost={props.toolsHost} state={props.state} userId={props.userId} received={items} sent={sent} route={props.messageId}
      openSkillNotice={props.openSkillNotice} navigate={props.navigate} mark={mark} error={error} mobile={props.mobile}/>
  </Suspense>
})
