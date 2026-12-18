import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatSkill } from '../core'
import { followPopupAnchor } from './popupAnchor'
import { SkillDetails, skillScope } from './SkillPreview'

type Props = {
  id: string
  command: {range: Range; query: string}
  items: ChatSkill[]
  active: number
  count: number
  showPreview: boolean
  showManage: boolean
  dismiss: () => void
  highlight: (index: number) => void
  choose: (skill: ChatSkill) => void
  manage: () => void
}

// A menu shows about ten rows. For long lists, keep the visible block, a
// buffer on either side and the active descendant for keyboard navigation.
const blockSize = 16

function SkillOptions({items, id, active, choose, highlight, showPreview}:
  Pick<Props, 'items' | 'id' | 'active' | 'choose' | 'highlight' | 'showPreview'>) {
  const list = useRef<HTMLDivElement>(null)
  const selected = useRef<HTMLDivElement>(null)
  const [block, setBlock] = useState(0)
  const count = items.length
  const windowed = count > blockSize * 3
  const start = windowed ? Math.max(0, (block - 1) * blockSize) : 0
  const end = windowed ? Math.min(count, (block + 2) * blockSize) : count
  const indices: number[] = []
  if (active < start) indices.push(active)
  for (let i = start; i < end; i++) indices.push(i)
  if (active >= end && active < count) indices.push(active)

  function trackScroll() {
    const node = list.current
    if (!node?.scrollHeight) return
    const next = Math.floor(node.scrollTop * count / (node.scrollHeight * blockSize))
    if (next !== block) setBlock(next)
  }

  useLayoutEffect(() => {
    const node = list.current!
    if (!active) {
      node.scrollTop = 0
      setBlock(0)
    } else {
      selected.current?.scrollIntoView({block:'nearest'})
      if (windowed) trackScroll()
    }
  }, [active, items])

  return <div role="listbox" ref={list} aria-label="Skills"
    onScroll={windowed ? trackScroll : undefined}
    style={windowed ? {display:'grid', gridTemplateRows:'repeat(' + count + ', var(--menu-row-height))'} : undefined}>
    {indices.map(i => {
      const item = items[i]
      return <div role="option" key={item.id} id={id + '-' + i} ref={active === i ? selected : undefined}
        style={windowed ? {gridRow:i + 1} : undefined} aria-posinset={i + 1} aria-setsize={count}
        aria-selected={active === i} aria-describedby={showPreview && active === i ? id + '-preview' : undefined}
        onPointerMove={event => { if (event.pointerType === 'mouse' && active !== i) highlight(i) }}
        onClick={() => choose(item)}>
        <span>{item.name}</span><small>{skillScope(item)}</small>
      </div>
    })}
  </div>
}

export function SkillMenu({id, command, items, active, count, showPreview, showManage, highlight, choose, manage, dismiss}: Props) {
  const popup = useRef<HTMLDivElement>(null)
  const current = items[active]
  const {startContainer, startOffset} = command.range

  // A portal lets the preview sit outside narrow side panes. Anchor to the
  // slash itself and use the visual viewport so the phone keyboard is excluded.
  useLayoutEffect(() => {
    const root = popup.current!
    const caret = new Range()
    caret.setStart(startContainer, startOffset)
    caret.collapse(true)
    return followPopupAnchor(root, caret, (box, {left, top, width, height, gap}) => {
      const above = Math.min(height, box.top - top - gap)
      const below = Math.min(height, top + height - box.bottom - gap)
      const up = below < Math.min(280, above)
      const room = up ? above : below
      const list = Math.min(300, width)
      const preview = Math.min(340, width - list - gap)
      const stacked = !showPreview || preview < 244
      const end = left + width
      const x = Math.min(end - list, Math.max(left, box.left))
      const flip = end - x - list < preview + gap && x - left > end - x - list
      root.toggleAttribute('data-above', up)
      root.toggleAttribute('data-compact', room < 220)
      const layout = stacked ? 'stack' : flip ? 'left' : 'right'
      if (root.dataset.layout !== layout) root.dataset.layout = layout
      root.style.width = list + 'px'
      root.style.left = (stacked ? x : flip ? Math.max(x, left + preview + gap) : Math.min(x, end - list - preview - gap)) + 'px'
      root.style.top = (up ? top + above : top + height - below) + 'px'
      root.style.transform = up ? 'translateY(-100%)' : ''
      root.style.setProperty('--skill-space', room + 'px')
      root.style.setProperty('--preview-width', preview + 'px')
    })
  }, [startContainer, startOffset, showPreview])

  useLayoutEffect(() => {
    if (!showPreview) return
    const preview = popup.current!.querySelector<HTMLElement>('.skill-preview')
    if (preview) preview.scrollTop = 0
  }, [current, command, showPreview])

  return createPortal(<div className="skill-popup" ref={popup} onMouseDown={event => event.preventDefault()}>
    <div className="skill-suggestions" id={id}>
      {items.length ? <>
        <div className="skill-heading">Skills <span>{count}</span></div>
        <SkillOptions items={items} id={id} active={active} choose={choose} highlight={highlight} showPreview={showPreview}/>
        {showManage &&
          <button type="button" className="skill-manage" id={id + '-' + items.length} tabIndex={-1}
            data-active={!current} onPointerMove={event => {
              if (event.pointerType === 'mouse' && current) highlight(items.length)
            }} onClick={manage}>Go to skills</button>}
      </> : <button type="button" className="skill-empty" tabIndex={-1}
        aria-label="Dismiss" aria-describedby={id + '-status'} onClick={dismiss}>
        <span role="status" id={id + '-status'}>No matching skills</span><small>Dismiss</small>
      </button>}
    </div>
    {showPreview && current && <div className="skill-preview" aria-live="polite">
      <SkillDetails skill={current} descriptionId={id + '-preview'}/>
    </div>}
  </div>, document.body)
}
