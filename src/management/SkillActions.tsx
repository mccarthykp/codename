import { Copy, Ellipsis, Pencil, Send, Trash2, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { repository, type AgentSkill, type SkillCandidate } from '../core'
import { OverlayPresence, useOverlayFade } from '../shell/OverlayPresence'
import { followPopupAnchor } from '../shell/popupAnchor'
import { Dialog, Feedback, messageOf } from './shared'

type EditableSkill = AgentSkill | SkillCandidate
export type SkillDecision = 'suggest' | 'promote' | 'decline' | 'delete'
type Action = 'edit' | SkillDecision

export function SkillConfirmation({action, name, busy, error, cancel, confirm}: {
  action: SkillDecision; name: string; busy: boolean; error: string; cancel: () => void; confirm: () => void
}) {
  const destructive = action === 'delete' || action === 'decline'
  const label = {suggest:'Send for review', promote:'Promote to workspace', decline:'Decline promotion', delete:'Delete skill'}[action]
  const message = {
    suggest: `Send a copy of “${name}” and its instructions to workspace admins for review. Your original stays personal.`,
    promote: `Make “${name}” available to everyone with Agent access? The original personal skill will stay unchanged.`,
    decline: `The person who submitted “${name}” will be notified. Their personal skill will stay unchanged.`,
    delete: `“${name}” and its instructions will be deleted.`,
  }[action]
  return <Dialog title={action === 'suggest' ? 'Promote to workspace?' : label + '?'} confirmation close={cancel}>
    <p className="mg-description">{message}</p>
    <Feedback error={error}/>
    <div className="mg-actions">
      <button type="button" className="mg-btn" disabled={busy} onClick={cancel}>Cancel</button>
      <button type="button" className={'mg-btn ' + (destructive ? 'danger' : 'primary')} disabled={busy} onClick={confirm}>{label}</button>
    </div>
  </Dialog>
}

function ActionsMenu({anchor, submitted, candidate, choose, close}: {
  anchor: HTMLButtonElement; submitted: boolean; candidate: boolean
  choose: (action: Action) => void; close: (open: boolean) => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const visible = useOverlayFade(menu)
  const dialog = anchor.closest('dialog')!
  useLayoutEffect(() => {
    if (!visible) return
    const node = menu.current!
    // Keep the menu inside the modal's focus scope but let it extend past the
    // rounded dialog edge when there is room in the viewport.
    const floating = typeof node.showPopover === 'function'
    if (floating && !node.matches(':popover-open')) {
      node.popover = 'manual'
      node.showPopover()
    }
    const stop = followPopupAnchor(node, anchor, (box, viewport) => {
      const {gap} = viewport
      const bounds = dialog.getBoundingClientRect()
      const x = floating ? 0 : bounds.left + dialog.clientLeft
      const y = floating ? 0 : bounds.top + dialog.clientTop
      const left = Math.max(viewport.left, x)
      const right = Math.min(viewport.left + viewport.width, floating ? Infinity : x + dialog.clientWidth)
      const top = Math.max(viewport.top, y)
      const bottom = Math.min(viewport.top + viewport.height, floating ? Infinity : y + dialog.clientHeight)
      const above = box.top - top - gap
      const below = bottom - box.bottom - gap
      node.style.maxWidth = Math.max(0, right - left) + 'px'
      const height = node.scrollHeight + node.offsetHeight - node.clientHeight
      const up = below < height && above > below
      const room = Math.max(0, up ? above : below)
      node.style.left = Math.max(left, Math.min(box.left, right - node.offsetWidth)) - x + 'px'
      node.style.top = (up ? box.top - gap - Math.min(height, room) : box.bottom + gap) - y + 'px'
      node.style.maxHeight = room + 'px'
    })
    node.querySelector('button')?.focus({preventScroll:true})
    function outside(event: Event) {
      const target = event.target as Node
      if (!node.contains(target) && !anchor.contains(target)) close(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      stop()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [anchor, dialog, visible, close])

  function navigate(event: KeyboardEvent) {
    const items = Array.from(menu.current!.querySelectorAll<HTMLButtonElement>('button:enabled'))
    const index = items.indexOf(event.target as HTMLButtonElement)
    let next: number
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        anchor.focus()
        close(false)
        return
      case 'Home': next = 0; break
      case 'End': next = items.length - 1; break
      case 'ArrowDown': next = (index + 1) % items.length; break
      case 'ArrowUp': next = (index + items.length - 1) % items.length; break
      default: return
    }
    event.preventDefault()
    items[next].focus()
  }

  return createPortal(<div ref={menu} role="menu" aria-label="Skill actions" className="skill-actions-menu overlay-scroll" onKeyDown={navigate}>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose('edit')}><Pencil/>Edit</button>
    <button type="button" role="menuitem" tabIndex={-1} disabled={submitted} onClick={() => choose(candidate ? 'edit' : 'suggest')}>
      <Send/>Promote to workspace
    </button>
    <button type="button" role="menuitem" tabIndex={-1} disabled><Copy/>Copy to team</button>
    <button type="button" role="menuitem" tabIndex={-1} className="text-danger" onClick={() => choose(candidate ? 'decline' : 'delete')}>
      {candidate ? <><X/>Decline</> : <><Trash2/>Delete</>}
    </button>
  </div>, dialog)
}

export function SkillActions({item, edit, submitted, actorId, admin}: {
  item: EditableSkill; edit: () => void; submitted: boolean; actorId: string; admin: boolean
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState(false)
  const [pending, setPending] = useState<SkillDecision>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const candidate = 'submittedBy' in item

  function choose(value: Action) {
    anchor.current?.focus({preventScroll:true})
    setMenu(false)
    if (value === 'edit') edit()
    else {
      setError('')
      setPending(value === 'suggest' && admin ? 'promote' : value)
    }
  }
  async function confirm() {
    if (busy) return
    setBusy(true)
    try {
      await repository.execute(actorId, pending === 'suggest' || pending === 'promote' ? {type:'suggestSkill', id:item.id} :
        candidate ? {type:'declineSkill', id:item.id, revision:item.revision} : {type:'deleteSkill', id:item.id})
      setPending(undefined)
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }
  function cancel() {
    if (!busy) setPending(undefined)
  }

  return <>
    <button type="button" ref={anchor} aria-label="Skill actions" aria-description={item.name}
      className="skill-actions icon-button" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
      <Ellipsis aria-hidden="true" />
    </button>
    <OverlayPresence>
      {menu && <ActionsMenu anchor={anchor.current!} candidate={candidate} submitted={submitted} choose={choose} close={setMenu}/>}
    </OverlayPresence>
    <OverlayPresence>
      {pending && <SkillConfirmation action={pending} name={item.name} busy={busy} error={error}
        cancel={cancel} confirm={confirm}/>}
    </OverlayPresence>
  </>
}
