import { Component, createRef, type ReactElement } from 'react'
import { canAnimate, play, seconds } from './motion'

type Props = { className: string; children: ReactElement[] }
type Snapshot = { height: number; tops: Map<HTMLElement, number> } | null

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
  return {height, tops}
}

export class MotionList extends Component<Props, object, Snapshot> {
  private list = createRef<HTMLDivElement>()
  private running: Array<() => void> = []

  getSnapshotBeforeUpdate(previous: Props): Snapshot {
    const {children} = this.props
    if (children.length === previous.children.length && children.every((row, i) => row.key === previous.children[i].key)) return null
    const before = canAnimate() ? measureList(this.list.current!) : null
    this.stop()
    return before
  }

  componentDidUpdate(_previous: Props, _state: object, before?: Snapshot) {
    if (!before) return
    const list = this.list.current!
    const after = measureList(list)
    const duration = seconds(list, '--reorder-duration-ms')
    if (before.height && after.height && Math.abs(before.height - after.height) > 1) {
      list.style.overflow = 'clip'
      this.running.push(play(list, 'height', before.height + 'px', after.height + 'px', duration, 'easeOut',
        () => { list.style.overflow = '' }))
    }
    for (const [row, top] of after.tops) {
      const start = before.tops.get(row)
      if (start === undefined) {
        this.running.push(play(row, 'opacity', '0.35', '1', duration, 'easeOut'))
      } else if (Math.abs(start - top) > 1) {
        // Keep even a full sort local so labels never fly across other rows.
        const dy = Math.max(-10, Math.min(10, start - top))
        this.running.push(play(row, 'transform', `translateY(${dy}px)`, 'none', duration, 'easeOut'))
      }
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
