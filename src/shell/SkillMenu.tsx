import { useLayoutEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { matchesSkillStart, type ChatSkill } from '../core'
import { followSkillAnchor, SkillDetails, skillScope } from './SkillPreview'

type Props = {
  id: string
  command: {range: Range; query: string}
  items: ChatSkill[]
  active: number
  count: number
  iconRef: RefObject<SVGSVGElement>
  dismiss: () => void
  highlight: (index: number) => void
  choose: (skill: ChatSkill) => void
  manage: () => void
}

export function SkillMenu({id, command, items, active, count, iconRef, highlight, choose, manage, dismiss}: Props) {
  const popup = useRef<HTMLDivElement>(null)
  const current = items[active]

  // A portal lets the preview sit outside narrow side panes. Anchor to the
  // slash itself and use the visual viewport so the phone keyboard is excluded.
  useLayoutEffect(() => {
    const root = popup.current!
    const caret = command.range.cloneRange()
    caret.collapse(true)
    return followSkillAnchor(root, caret, (box, {left, top, width, height, gap}) => {
      const above = Math.min(height, box.top - top - gap)
      const below = Math.min(height, top + height - box.bottom - gap)
      const up = below < Math.min(280, above)
      const room = up ? above : below
      const list = Math.min(300, width)
      const preview = Math.min(340, width - list - gap)
      const stacked = preview < 244
      const end = left + width
      const x = Math.min(end - list, Math.max(left, box.left))
      const flip = end - x - list < preview + gap && x - left > end - x - list
      root.toggleAttribute('data-above', up)
      root.toggleAttribute('data-compact', room < 220)
      root.dataset.layout = stacked ? 'stack' : flip ? 'left' : 'right'
      root.style.width = list + 'px'
      root.style.left = (stacked ? x : flip ? Math.max(x, left + preview + gap) : Math.min(x, end - list - preview - gap)) + 'px'
      root.style.top = (up ? top + above : top + height - below) + 'px'
      root.style.transform = up ? 'translateY(-100%)' : ''
      root.style.setProperty('--skill-space', room + 'px')
      root.style.setProperty('--preview-width', preview + 'px')
    })
  }, [command])

  useLayoutEffect(() => {
    const root = popup.current!
    const selected = root.querySelector<HTMLElement>('[aria-selected=true]')
    selected?.scrollIntoView({block:'nearest'})
    const preview = root.querySelector<HTMLElement>('.skill-preview')
    if (preview) preview.scrollTop = 0
  }, [current, command])

  return createPortal(<div className="skill-popup" ref={popup} onMouseDown={event => event.preventDefault()}>
    <div className="skill-suggestions">
      {current ? <>
        <div className="skill-heading">Skills <span>{count}</span></div>
        <div role="listbox" id={id} aria-label="Skills">
          {items.map((item, i) => <div role="option" key={item.id} id={id + '-' + i}
            aria-selected={active === i} aria-describedby={active === i ? id + '-preview' : undefined}
            onPointerMove={event => { if (event.pointerType === 'mouse' && active !== i) highlight(i) }}
            onClick={() => choose(item)}>
            <span>{item.name}</span><small>{skillScope(item)}</small>
          </div>)}
        </div>
        {!matchesSkillStart(items, command.query) &&
          <button type="button" className="skill-manage" tabIndex={-1} onClick={manage}>Go to skills</button>}
      </> : <div className="skill-empty" id={id}>
        <span role="status">No matching skills</span>
        <button type="button" tabIndex={-1} onClick={dismiss}>Dismiss</button>
      </div>}
    </div>
    {current && <div className="skill-preview" aria-live="polite">
      <SkillDetails skill={current} descriptionId={id + '-preview'} iconRef={iconRef}/>
    </div>}
  </div>, document.body)
}
