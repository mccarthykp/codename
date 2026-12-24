import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatSkill } from '../../core'
import { followPopupAnchor } from '../../shell/popupAnchor'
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

  const trackScroll = useCallback(() => {
    const node = list.current
    if (!node?.scrollHeight) return
    const next = Math.floor(node.scrollTop * count / (node.scrollHeight * blockSize))
    setBlock(next)
  }, [count])

  useLayoutEffect(() => {
    const node = list.current!
    if (!active) {
      node.scrollTop = 0
      setBlock(0)
    } else {
      selected.current?.scrollIntoView({block:'nearest'})
      if (windowed) trackScroll()
    }
  }, [active, items, windowed, trackScroll])

  return <div role="listbox" ref={list} aria-label="Skills"
    onScroll={windowed ? trackScroll : undefined}
    style={windowed ? {display:'grid', gridTemplateRows:'repeat(' + count + ', max(var(--menu-row-height), 1lh + 2 * var(--menu-row-padding-y)))'} : undefined}>
    {indices.map(i => {
      const item = items[i]
      return <div role="option" key={item.id} data-skill-id={item.id} id={id + '-' + i} ref={active === i ? selected : undefined}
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
  // The mobile portal follows the keyboard-sized pane. Desktop previews
  // can extend beyond either composer, so keep them in the document portal.
  const host = showPreview ? null : command.range.endContainer.parentElement?.closest<HTMLElement>('.work-body')
  useLayoutEffect(() => {
    const root = popup.current!
    const caret = command.range.cloneRange()
    caret.collapse(false)
    const field = caret.startContainer.parentElement?.closest<HTMLElement>('.chat-editor')
    return followPopupAnchor(root, caret, (rect, {left, top, width, height, gap, origin}) => {
      let box = rect
      if (!rect.height) {
        // Some engines return an empty collapsed range at a line boundary.
        const lines = command.range.getClientRects()
        const line = lines[lines.length - 1]
        if (!line) return
        box = new DOMRect(line.right, line.top, 0, line.height)
      }
      // WebKit can leave the selection beyond the visible editor after a
      // multiline paste or keyboard resize. Scroll only the editable field.
      if (field && field.scrollHeight > field.clientHeight) {
        const bounds = field.getBoundingClientRect()
        const delta = Math.min(0, box.top - bounds.top) || Math.max(0, box.bottom - bounds.bottom)
        if (Math.abs(delta) >= 1) {
          const before = field.scrollTop
          field.scrollTop += delta
          box = new DOMRect(box.left, box.top + before - field.scrollTop, 0, box.height)
        }
      }
      const above = Math.max(0, Math.min(height, box.top - top - gap))
      const below = Math.max(0, Math.min(height, top + height - box.bottom - gap))
      const up = below < Math.min(280, above)
      const room = up ? above : below
      const list = Math.min(300, width)
      const end = left + width
      const x = Math.min(end - list, Math.max(left, box.left))
      // Fit the preview around the anchored results without shifting the list.
      const before = x - left - gap
      const after = end - x - list - gap
      const preview = Math.min(340, Math.max(before, after))
      const stacked = !showPreview || preview < 244
      const flip = after < preview
      root.toggleAttribute('data-above', up)
      root.toggleAttribute('data-compact', room < 220)
      const layout = stacked ? 'stack' : flip ? 'left' : 'right'
      if (root.dataset.layout !== layout) root.dataset.layout = layout
      root.style.width = list + 'px'
      const menuTop = up ? top + above : top + height - below
      root.style.left = x - (origin?.left ?? 0) + 'px'
      root.style.top = menuTop - (origin?.top ?? 0) + 'px'
      root.style.transform = up ? 'translateY(-100%)' : ''
      root.style.setProperty('--skill-space', room + 'px')
      root.style.setProperty('--preview-width', preview + 'px')
    }, host)
  }, [command, showPreview, host])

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
  </div>, host ?? document.body)
}
