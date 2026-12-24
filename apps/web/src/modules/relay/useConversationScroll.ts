import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { atBottom, mobileChat } from '../../shell/MessageStack'
import type { Conversation } from '../../core'
import { incoming, pendingMessage, type ConversationPositions, type Position, type Reading, type Selection } from './relayReading'

function find(log:HTMLElement, id:string) {
  return log.querySelector<HTMLElement>('[data-message-id="' + CSS.escape(id) + '"]')
}

function headerHeight(log:HTMLElement) {
  return log.querySelector<HTMLElement>('.thread-day')?.offsetHeight ?? 0
}

// Store an ID and a relative offset, never a DOM node or message text.
// This also works when earlier rows have changed height while we were away.
function measure(log:HTMLElement):Position {
  const {top,left} = log.getBoundingClientRect()
  const hit = document.elementFromPoint(left + 8, top + headerHeight(log) + 1)?.closest<HTMLElement>('[data-message-id]')
  const row = hit && log.contains(hit) ? hit : undefined
  return {top:log.scrollTop, end:atBottom(log),
    id:row?.dataset.messageId, offset:row && row.getBoundingClientRect().top - top}
}

function restore(log:HTMLElement, point:Position) {
  const row = point.id && find(log,point.id)
  const top = row && point.offset !== undefined
    ? log.scrollTop + row.getBoundingClientRect().top - log.getBoundingClientRect().top - point.offset
    : point.top
  if (Math.abs(log.scrollTop - top) >= 0.5) {
    log.scrollTop = top
    // The resulting scroll event can arrive a frame later, after the next
    // layout change. It must not replace the original anchor and offset.
    point.top = log.scrollTop
  }
}

export function useConversationScroll({log,row,positions,reading,resumeLink,selection,mobileThread,messageId,userId,expand,searching}:{
  log:RefObject<HTMLDivElement>; row:Conversation; positions:ConversationPositions; reading:Reading
  resumeLink?:string; selection?:Selection
  mobileThread?:string; messageId?:string; searching:boolean; userId:string; expand:(parent:string) => void
}) {
  const [jump,setJump] = useState(false)
  const newest = row.messages.at(-1)
  const first = useRef(true)
  const link = useRef(resumeLink)
  const branch = useRef<string>()
  const jumping = useRef<string>()
  const destination = useRef<Reading['pending'][number]>()
  const key = mobileThread ? 'branch' : 'main'

  const checkPending = useCallback((node:HTMLElement) => {
    if (!reading.pending.length) return
    const viewport = node.getBoundingClientRect()
    const top = viewport.top + headerHeight(node)
    let visible = false
    destination.current = undefined
    reading.pending = reading.pending.filter(item => {
      const target = find(node,item.id) ?? (item.parent && find(node,item.parent))
      if (!target) return false
      if (target.closest('[hidden]')) return true
      const box = target.getBoundingClientRect()
      if (box.bottom <= top) return false
      if (box.top < viewport.bottom) visible = true
      else destination.current = item
      return true
    })
    if (!destination.current && visible) {
      reading.pending = reading.pending.filter(item => !!mobileThread && item.parent !== mobileThread)
    }
    setJump(!!destination.current && !visible)
  }, [reading, mobileThread])

  const remember = useCallback(() => {
    const node = log.current!
    if (!node.clientHeight) return
    if (reading[key]?.top !== node.scrollTop) reading[key] = measure(node)
    checkPending(node)
  }, [checkPending, log, reading, key])

  useLayoutEffect(() => {
    reading.selection = selection
  }, [selection,reading])

  // Keep storage writes off the scroll path. Flush on navigation and when
  // the page is hidden, including mobile browsers that suspend before unload.
  useLayoutEffect(() => {
    const node = log.current!
    const save = () => positions.save(row.id,reading)
    const flush = () => {
      if (node.clientHeight && reading[key]?.top !== node.scrollTop) reading[key] = measure(node)
      save()
    }
    const visibility = () => { if (document.hidden) flush() }
    node.addEventListener('scrollend',save)
    window.addEventListener('pagehide',flush)
    document.addEventListener('visibilitychange',visibility)
    return () => {
      node.removeEventListener('scrollend',save)
      window.removeEventListener('pagehide',flush)
      document.removeEventListener('visibilitychange',visibility)
      save()
    }
  }, [positions,reading,row.id,key,log])

  // Toggling search can expand or collapse a matching reply above the
  // viewport. Restore the visible line, even when scrollTop didn't change.
  const wasSearching = useRef(searching)
  useLayoutEffect(() => {
    if (wasSearching.current === searching) return
    wasSearching.current = searching
    if (!mobileThread && reading.main?.id) restore(log.current!,reading.main)
  }, [searching, mobileThread, reading, log])

  useLayoutEffect(() => {
    // Search owns the viewport. Keep incoming entries pending until the
    // reader exits, without treating a temporary reveal as opening a thread.
    if (searching) return
    const node = log.current!
    const initial = first.current
    const switched = mobileThread !== branch.current
    const direct = messageId && link.current !== messageId
    // A link in the current conversation can arrive before the parent expands.
    const target = direct ? find(node,messageId) : null
    if (direct && (!target || target.closest('[hidden]'))) return
    const point = reading[key]
    const previous = reading.last
    first.current = false
    link.current = messageId
    branch.current = mobileThread
    reading.last = newest?.id

    if (initial || switched) {
      if (point && (!mobileThread || initial)) {
        if (mobileChat.matches && point.end) node.scrollTop = node.scrollHeight
        else restore(node,point)
      } else node.scrollTop = mobileThread ? 0 : node.scrollHeight
      if (!mobileThread) {
        reading.branch = undefined
        // During Back, both the reply list and composer context are exiting.
        // Restore against the final viewport before either animation paints.
        if (switched) {
          const preview = node.parentElement?.querySelector<HTMLElement>('.relay-composer > [aria-hidden=true]')
          const replies = node.querySelector<HTMLElement>('.thread-item > [aria-hidden=true]')
          const end = node.scrollHeight-node.clientHeight-(preview?.offsetHeight ?? 0)-(replies?.offsetHeight ?? 0)
          node.scrollTop = point && !point.end ? Math.min(node.scrollTop,end) : end
        }
      }
    }

    if (target) {
      history.replaceState({...history.state,relayUser:userId,relayMessage:messageId}, '')
      reading.pending = []
      setJump(false)
      target.scrollIntoView({block:'nearest'})
    } else if (mobileChat.matches && !initial && !previous && newest && !mobileThread) {
      node.scrollTop = node.scrollHeight
    } else if (previous && newest && previous !== newest.id) {
      // Replay can deliver several messages together. A removal, an edit or
      // a receipt is not an arrival. Keep explicit links ahead of restoration.
      let start = row.messages.length - 1
      while (start >= 0 && row.messages[start].id !== previous) start--
      if (start >= 0) {
        const mine = newest.userId !== userId
        const parent = newest.kind === 'chat' ? newest.replyTo : undefined
        const inView = !mobileThread || mobileThread === parent
        if (parent && mine && selection?.parent === parent && !selection.expanded) {
          expand(parent)
          // A first reply adds its summary below the parent. Keep that
          // summary in view if we sent from the bottom during a resize.
          const last = find(node,parent)
          if (point?.end || (last && node.scrollHeight-node.scrollTop-node.clientHeight < last.offsetHeight)) {
            reading.main = undefined
          }
          return
        } else if (inView && (mine || point?.end) && (!parent || selection?.parent === parent)) {
          if (parent) find(node,newest.id)?.scrollIntoView({block:'nearest'})
          else node.scrollTop = node.scrollHeight
        } else {
          for (const entry of row.messages.slice(start+1)) {
            if (incoming(entry,userId)) reading.pending.push(pendingMessage(entry))
          }
        }
      }
    }
    if (jumping.current) {
      find(node,jumping.current)?.scrollIntoView({block:'end'})
      jumping.current = undefined
    }
    remember()
  }, [newest, row.messages, mobileThread, messageId, selection, searching, reading, log, key, userId, expand, remember])

  // Watch the content once per conversation. Re-anchor the first visible
  // message when a disclosure, image or edit above it changes the layout.
  useLayoutEffect(() => {
    if (searching) return
    const node = log.current!
    const observer = new ResizeObserver(() => {
      if (!node.clientHeight) return
      const point = reading[key]
      // WebKit can clamp scrollTop before the composer settles into its
      // taller layout on keyboard dismissal. Follow the bottom anchor even
      // when that temporary scroll position no longer matches point.top.
      if (point?.end && mobileChat.matches) {
        if (!atBottom(node)) node.scrollTop = node.scrollHeight
        point.top = node.scrollTop
      } else if (point?.id && Math.abs(node.scrollTop - point.top) < 1) restore(node,point)
      checkPending(node)
    })
    observer.observe(node)
    observer.observe(node.querySelector('.thread-history')!)
    return () => observer.disconnect()
  }, [key, reading, searching, log, checkPending])

  function jumpToLatest() {
    const node = log.current!
    const target = destination.current
    if (target?.parent && !find(node,target.id)) {
      jumping.current = target.id
      expand(target.parent)
    } else if (target) {
      find(node,target.id)?.scrollIntoView({block:'end'})
    }
    reading.pending = []
    setJump(false)
  }
  function onScroll() {
    const point = reading[key]
    const node = log.current!
    // A keyboard resize can dispatch scroll before ResizeObserver. If the
    // old end is now beyond the scroll range, let resize settle it first.
    if (!searching && point?.end && mobileChat.matches && point.top > node.scrollHeight - node.clientHeight + 1) return
    remember()
  }
  return {jump,jumpToLatest,onScroll}
}
