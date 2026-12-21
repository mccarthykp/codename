import { Component, createRef, type ReactElement } from 'react'
import { canAnimate, play, seconds } from './motion'

type Props = { count:number; branch?:string; children:ReactElement }
type Snapshot = { height:number; offset:number } | null

// Match the narrow dashboard and the short, landscape phone layout in chatViewport.css.
export const mobileChat = window.matchMedia('(max-width:760px), (pointer:coarse) and (hover:none) and (max-height:500px)')

export function atBottom(log:HTMLElement) {
  return log.scrollHeight - log.clientHeight - log.scrollTop <= 1
}

// A transform on the history also moves sticky dates. Offset the date at
// the final scroll boundary so messages can slide beneath it. Start from
// the newest day and only measure groups that can be in the viewport.
function pinnedDate(list:HTMLElement, top:number) {
  for (let group = list.lastElementChild; group; group = group.previousElementSibling) {
    if (!group.classList.contains('thread-day-group')) break
    const box = group.getBoundingClientRect()
    if (!box.height || box.top >= top) continue
    const date = group.firstElementChild
    if (date instanceof HTMLElement && date.classList.contains('thread-day')) {
      return {date, inset:top - box.top}
    }
    break
  }
  return undefined
}

// Short mobile conversations grow up from the composer. For long ones the
// scroll position advances instead. In both cases the new content height is
// the distance to travel. The outer frame clips motion out of scrollHeight.
export class MessageStack extends Component<Props, object, Snapshot> {
  private frame = createRef<HTMLDivElement>()
  private cancel?: () => void

  override getSnapshotBeforeUpdate(previous:Props):Snapshot {
    const {count, branch} = this.props
    if (branch === previous.branch && count === previous.count) return null
    const frame = this.frame.current!
    let before:Snapshot = null
    // Leave saved positions, thread switches and edits alone.
    if (mobileChat.matches && branch === previous.branch && count > previous.count && canAnimate() && atBottom(frame.parentElement!)) {
      const {bottom, height} = frame.getBoundingClientRect()
      before = {height, offset:frame.firstElementChild!.getBoundingClientRect().bottom - bottom}
    }
    this.cancel?.()
    return before
  }

  override componentDidUpdate(_previous:Props, _state:object, before?:Snapshot) {
    if (!before) return
    const frame = this.frame.current!
    const viewport = frame.parentElement!.clientHeight
    const {height, bottom} = frame.getBoundingClientRect()
    const rise = Math.min(viewport, height - before.height + before.offset)
    if (rise < 1) return
    const list = frame.firstElementChild as HTMLElement
    const replies = this.props.branch && list.querySelector<HTMLElement>('.inline-replies')
    const top = bottom - viewport
    const pinned = height > viewport && ((replies && pinnedDate(replies, top)) || pinnedDate(list, top))
    const duration = seconds(list, '--nav-duration-ms')
    const move = (node:HTMLElement, offset:number) =>
      play(node, {transform:['translateY(' + offset + 'px)', 'none']}, duration, 'out')
    const stop = move(list, rise)
    const unpin = pinned && move(pinned.date, -Math.min(rise, pinned.inset))
    this.cancel = () => { stop(); if (unpin) unpin() }
  }

  override componentWillUnmount() { this.cancel?.() }

  override render() {
    return <div className="conversation-stack" ref={this.frame}>{this.props.children}</div>
  }
}
