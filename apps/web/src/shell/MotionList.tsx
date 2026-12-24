import { Component, createRef, type ReactElement } from 'react'
import { canAnimate, play, seconds, type Tracks } from './motion'

type Props = { className: string; children: ReactElement[]; animateInsertions?: boolean }
type Snapshot = (ReturnType<typeof measureList> & {rows?: Set<Element>}) | null

// React's pre-commit snapshot captures interrupted movement before keyed rows move.
// No observers, per-frame measurements, or work on an unchanged result set.
function measureList(list: HTMLElement) {
  const {top, height} = list.getBoundingClientRect()
  const tops = new Map<HTMLElement, number>()
  const bottom = window.innerHeight
  for (const row of list.children) {
    if (!(row instanceof HTMLElement)) continue
    const bounds = row.getBoundingClientRect()
    if (bounds.top > bottom) break
    if (bounds.bottom >= 0) tops.set(row, bounds.top - top)
  }
  return {top, height, tops}
}

export class MotionList extends Component<Props, object, Snapshot> {
  private list = createRef<HTMLDivElement>()
  private running = new Set<() => void>()

  override getSnapshotBeforeUpdate(previous: Props): Snapshot {
    const {children} = this.props
    if (children.length === previous.children.length && children.every((row, i) => row.key === previous.children[i].key)) return null
    const list = this.list.current!
    const before: Snapshot = canAnimate() ? measureList(list) : null
    // The visible rows already identify every retained node in short lists.
    if (before && before.tops.size < list.childElementCount) before.rows = new Set(list.children)
    this.stop()
    return before
  }

  override componentDidUpdate(previous: Props, _state: object, before?: Snapshot) {
    if (!before) return
    const list = this.list.current!
    const duration = seconds(list, '--reorder-duration-ms')
    if (!duration) return
    const after = measureList(list)
    const animate = (node: HTMLElement, tracks: Tracks, offset?: number[]) => {
      const cancel = play(node, tracks, duration, 'out', () => {
        this.running.delete(cancel)
        if (node === list) list.style.overflow = ''
      }, offset)
      this.running.add(cancel)
    }
    // Arrivals push existing inbox cards down by the full inserted height.
    // Include any toolbar that appeared with the first unread notification.
    const inserting = this.props.animateInsertions && this.props.children.length > previous.children.length
    if (!inserting && before.height && after.height && Math.abs(before.height - after.height) > 1) {
      list.style.overflow = 'clip'
      animate(list, {height: [before.height + 'px', after.height + 'px']})
    }
    for (const [row, top] of after.tops) {
      const start = before.tops.get(row)
      if (start === undefined) {
        // A retained row may have been outside the measured viewport before sorting.
        if (before.rows?.has(row)) continue
        if (inserting) animate(row, {opacity: ['0', '0', '1']}, [0, .3, 1])
        else animate(row, {opacity: ['0.35', '1']})
        continue
      }
      // Keep even a full sort local so labels never fly across other rows.
      const dy = inserting ? start - top + before.top - after.top : Math.max(-10, Math.min(10, start - top))
      if (Math.abs(dy) > 1) animate(row, {transform: [`translateY(${dy}px)`, 'none']})
    }
  }

  private stop() {
    if (!this.running.size) return
    this.running.forEach(cancel => cancel())
    this.running.clear()
    if (this.list.current) this.list.current.style.overflow = ''
  }

  override componentWillUnmount() { this.stop() }

  override render() {
    return <div className={this.props.className + ' content-start'} ref={this.list}>{this.props.children}</div>
  }
}
