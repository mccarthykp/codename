import { Component, createRef, type ReactElement } from 'react'
import { canAnimate, play, seconds } from './motion'

type Props = { className: string; children: ReactElement[]; animateInsertions?: boolean }
type Snapshot = { top: number; height: number; tops: Map<HTMLElement, number>; rows: Set<Element> } | null

// React's pre-commit snapshot captures interrupted movement before keyed rows move.
// No observers, per-frame measurements, or work on an unchanged result set.
function measureList(list: HTMLElement) {
  const {top, height} = list.getBoundingClientRect()
  const tops = new Map<HTMLElement, number>()
  for (const row of list.children) {
    if (!(row instanceof HTMLElement)) continue
    const bounds = row.getBoundingClientRect()
    if (bounds.top > window.innerHeight) break
    if (bounds.bottom >= 0) tops.set(row, bounds.top - top)
  }
  return {top, height, tops}
}

export class MotionList extends Component<Props, object, Snapshot> {
  private list = createRef<HTMLDivElement>()
  private running: Array<() => void> = []

  getSnapshotBeforeUpdate(previous: Props): Snapshot {
    const {children} = this.props
    if (children.length === previous.children.length && children.every((row, i) => row.key === previous.children[i].key)) return null
    const list = this.list.current!
    const before = canAnimate() ? {...measureList(list), rows: new Set(list.children)} : null
    this.stop()
    return before
  }

  componentDidUpdate(previous: Props, _state: object, before?: Snapshot) {
    if (!before) return
    const list = this.list.current!
    const after = measureList(list)
    const duration = seconds(list, '--reorder-duration-ms')
    // Arrivals push existing inbox cards down by the full inserted height.
    // Include any toolbar that appeared with the first unread notification.
    const inserting = this.props.animateInsertions && this.props.children.length > previous.children.length
    if (!inserting && before.height && after.height && Math.abs(before.height - after.height) > 1) {
      list.style.overflow = 'clip'
      this.running.push(play(list, 'height', before.height + 'px', after.height + 'px', duration, 'easeOut',
        () => { list.style.overflow = '' }))
    }
    for (const [row, top] of after.tops) {
      const start = before.tops.get(row)
      if (start === undefined) {
        // A retained row may have been outside the measured viewport before sorting.
        if (before.rows.has(row)) continue
        this.running.push(play(row, 'opacity', inserting ? '0' : '0.35', '1', duration, 'easeOut',
          undefined, inserting ? ['0'] : [], .3))
        continue
      }
      // Keep even a full sort local so labels never fly across other rows.
      const dy = inserting ? start - top + before.top - after.top : Math.max(-10, Math.min(10, start - top))
      if (Math.abs(dy) > 1) this.running.push(play(row, 'transform', `translateY(${dy}px)`, 'none', duration, 'easeOut'))
    }
  }

  private stop() {
    this.running.forEach(cancel => cancel())
    this.running = []
    if (this.list.current) this.list.current.style.overflow = ''
  }

  componentWillUnmount() { this.stop() }

  render() {
    return <div className={this.props.className + ' content-start'} ref={this.list}>{this.props.children}</div>
  }
}
