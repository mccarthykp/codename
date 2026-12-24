import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Maximize, Network, Trash2, X } from 'lucide-react'
import { repository, type OrgChartCommand, type OrgChartNode, type User } from '../../core'
import { Button, IconButton } from '../../design'
import { OrgConnections } from './OrgConnections'
import { OrgSearch, Person } from './OrgSearch'
import { toWorld, type Point } from './orgCamera'
import { useOrgViewport } from './useOrgViewport'

type Props = {userId: string; editable: boolean; mobile: boolean; members: User[]; nodes: readonly OrgChartNode[]}
type Drag = {pointerId: number; start: Point; origin: Point}

export default function OrgChart({userId, editable, mobile, members, nodes: saved}: Props) {
  const [queue, setQueue] = useState<string[]>([])
  const [selected, select] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<OrgChartNode | null>(null)
  const dragged = useRef(false)
  const drag = useRef<Drag | null>(null)
  const focusPlaced = useRef<string | null>(null)
  const {nodes, unit, grid, pill, frame, camera, fit, pointer, chart, world, tools, fitButton, surface} =
    useOrgViewport(saved, mobile)
  const directory = useMemo(() => new Map(members.map(member => [member.id, member])), [members])
  const placed = useMemo(() => new Map(nodes.map(node => [node.userId, node])), [nodes])
  const pending = queue.filter(id => directory.has(id) && !placed.has(id))
  const available = useMemo(() => {
    if (!editable) return members.filter(member => placed.has(member.id))
    const staged = new Set(queue)
    return members.filter(member => !placed.has(member.id) && !staged.has(member.id))
  }, [editable, members, placed, queue])
  const first = editable && selected && placed.get(selected)
  const drawing = useMemo(() => {
    if (!preview || !placed.has(preview.userId)) return nodes
    return nodes.map(node => node.userId === preview.userId ? preview : node)
  }, [nodes, placed, preview])

  useLayoutEffect(() => {
    const id = focusPlaced.current
    if (!id || !placed.has(id)) return
    focusPlaced.current = null
    world.current?.querySelector<HTMLButtonElement>('.org-node[data-user-id="' + CSS.escape(id) + '"]')
      ?.focus({preventScroll: true})
  }, [placed, world])

  const fitToScreen = useCallback(() => {
    fit()
    select(null)
    setError('')
  }, [fit])

  useEffect(() => {
    // Clicking the current route again doesn't fire hashchange or remount the view.
    const sidebar = document.getElementById('workspace-sidebar')
    function reselect(event: MouseEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('a[href="#org-chart"][aria-current="page"]')) {
        fitToScreen()
      }
    }
    sidebar?.addEventListener('click', reselect)
    return () => sidebar?.removeEventListener('click', reselect)
  }, [fitToScreen])

  function choose(id: string) {
    setError('')
    if (editable) {
      setQueue([...pending, id])
      select(null)
      return
    }
    const node = placed.get(id)
    if (!node) return
    const {left, right, center} = frame.current
    const scale = Math.min(1.5, (right - left) / pill.width)
    camera.current!.focus({x: center.x - node.x * scale, y: center.y - node.y * scale, scale})
    select(id)
    surface.ref.current?.focus({preventScroll: true})
  }

  function discard(id: string) {
    setQueue(previous => previous.filter(item => item !== id))
  }

  async function save(command: OrgChartCommand) {
    if (!editable) return
    setError('')
    try {
      await repository.execute(userId, command)
      if (command.type === 'placeOrgMember') discard(command.userId)
    } catch (reason) {
      focusPlaced.current = null
      setError(reason instanceof Error ? reason.message : 'Unable to save this change.')
    }
  }

  function connect(node: OrgChartNode) {
    setError('')
    if (!first || first === node) {
      select(first ? null : node.userId)
      return
    }
    // An existing link can be removed even if the manager has since moved.
    const linked = first.parentId === node.userId ? first : node.parentId === first.userId ? node : null
    if (linked) void save({type: 'setOrgParent', userId: linked.userId, parentId: null})
    else {
      if (first.y === node.y) {
        setError('Move the manager above the other person to connect them.')
        return
      }
      const [parent, child] = first.y < node.y ? [first, node] : [node, first]
      void save({type: 'setOrgParent', userId: child.userId, parentId: parent.userId})
    }
    select(null)
  }

  function remove(id: string) {
    select(null)
    surface.ref.current?.focus({preventScroll:true})
    void save({type: 'removeOrgMember', userId: id})
  }

  function occupied(id: string, point: Point) {
    return nodes.some(node => node.userId !== id && Math.abs(point.x - node.x) < pill.width + 8 * unit &&
      Math.abs(point.y - node.y) < pill.height + 8 * unit)
  }

  function snap({x, y}: Point) {
    return {x: Math.round(x / grid) * grid, y: Math.round(y / grid) * grid}
  }

  function place(id: string, point: Point, autoFit = false) {
    if (occupied(id, point)) {
      setError('Choose an open spot on the chart.')
      return
    }
    // Preserve the user's framing for manual placement.
    if (autoFit) fit()
    else camera.current!.hold()
    void save({type: 'placeOrgMember', userId: id, x: point.x / unit, y: point.y / unit})
  }

  function placeAtCenter(id: string) {
    const point = snap(toWorld(frame.current.center, camera.current!.position))
    while (occupied(id, point)) point.y += Math.ceil(pill.height / grid + 2) * grid
    place(id, point, true)
  }

  function dragHandlers(id: string) {
    const node = placed.get(id)
    function position(current: Point, action: Drag) {
      const {scale} = camera.current!.position
      const x = action.origin.x + (current.x - action.start.x) / scale
      const y = action.origin.y + (current.y - action.start.y) / scale
      return snap({x, y})
    }
    return {
      onFocus(event: React.FocusEvent<HTMLButtonElement>) {
        // Tab can reach people outside a zoomed or panned view.
        if (!node || !event.currentTarget.matches(':focus-visible')) return
        const view = camera.current!.position
        const x = view.x + node.x * view.scale, y = view.y + node.y * view.scale
        const {left, right, top, bottom} = frame.current
        if (x < left || x > right || y < top || y > bottom) fit()
      },
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (!event.isPrimary || event.button !== 0) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        camera.current!.stop()
        const start = pointer(event)
        dragged.current = false
        drag.current = {pointerId: event.pointerId, start, origin: node ?? toWorld(start, camera.current!.position)}
      },
      onPointerMove(event: PointerEvent) {
        const action = drag.current
        if (!action || event.pointerId !== action.pointerId) return
        const current = pointer(event)
        if (!dragged.current && Math.hypot(current.x - action.start.x, current.y - action.start.y) < 4) return
        dragged.current = true
        const {x, y} = position(current, action)
        if (preview?.userId !== id || preview.x !== x || preview.y !== y) setPreview({...node, userId:id, x, y})
      },
      onPointerUp(event: PointerEvent) {
        const action = drag.current
        if (!action || event.pointerId !== action.pointerId || !dragged.current) return
        const target = document.elementFromPoint(event.clientX, event.clientY)
        if (surface.ref.current?.contains(target)) place(id, position(pointer(event), action))
        setPreview(null)
      },
      onLostPointerCapture() {
        drag.current = null
        setPreview(null)
      },
      onClick(event: React.MouseEvent<HTMLButtonElement>) {
        if (event.detail && dragged.current) return
        if (node) {
          // Safari doesn't normally focus a button clicked with the mouse.
          event.currentTarget.focus({preventScroll: true})
          connect(node)
        } else {
          if (!event.detail) focusPlaced.current = id
          placeAtCenter(id)
        }
      },
      onKeyDown(event: React.KeyboardEvent) {
        if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return
        if (event.key === 'Backspace' && first) return
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault()
          if (node) remove(id)
          else discard(id)
        } else if (node && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault()
          const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
          const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
          place(id, {x: node.x + dx * grid, y: node.y + dy * grid})
        }
      },
    }
  }

  function chartKey(event: React.KeyboardEvent) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
    if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
      event.target.closest('input, textarea, select, [role=textbox], [role=combobox]'))) return
    if (event.key === 'Escape') { select(null); setError('') }
    if (first && event.key === 'Backspace' && !event.repeat) {
      event.preventDefault()
      remove(first.userId)
    }
  }

  return <div className="org-chart" ref={chart} onKeyDown={chartKey}>
    <h1 className="sr-only">Org chart</h1>
    <div className="org-tools" ref={tools}>
      {(editable || nodes.length > 0) && <OrgSearch members={available} editable={editable} onChoose={choose}/>}
      {pending.length > 0 && <div className="org-queue">
        {pending.map(id => {
          const member = directory.get(id)!
          return <div key={id} className="org-slot">
            <Button pill className="org-person org-pending" data-user-id={id} {...dragHandlers(id)}
              aria-label={'Place ' + member.name + ' on chart'}>
              <Person member={member}/>
            </Button>
            <IconButton icon={X} label={'Remove ' + member.name + ' from queue'} data-tooltip="right" onClick={() => discard(id)}/>
          </div>
        })}
      </div>}
    </div>
    <div className="org-viewport" {...surface} role="region" aria-label="Org chart canvas" tabIndex={0}
      aria-describedby="org-help" onPointerDown={event => { select(null); setError(''); surface.onPointerDown(event) }}>
      <span className="sr-only" id="org-help">
        Drag or use arrow keys to pan. Use plus and minus to zoom.
        {editable && ' Drag people onto the chart or press Enter to place them. Arrow keys move a person. Delete removes them from the chart. Select two people to connect or disconnect them.'}
      </span>
      {!nodes.length && !preview && <div className="org-empty">
        <Network aria-hidden="true"/>
        <span>{!editable ? 'No one on the chart yet' : pending.length
          ? 'Drag a person onto the grid.' : 'Search for a workspace user to add them.'}</span>
      </div>}
      <div ref={world} className="org-world">
        <OrgConnections nodes={drawing} width={pill.width} height={pill.height}/>
        {drawing.map(node => {
          const member = directory.get(node.userId)!
          const style = {left: node.x, top: node.y}
          const manager = node.parentId && directory.get(node.parentId)
          const content = <><Person member={member}/>
            {manager && <span className="sr-only">Reports to {manager.name}</span>}</>
          return editable ?
            <Button key={member.id} pill style={style} className="org-person org-node" data-user-id={member.id}
              data-dragging={preview?.userId === member.id || undefined} aria-pressed={selected === member.id}
              {...dragHandlers(member.id)}>{content}</Button> :
            <div key={member.id} style={style} className="org-person org-node" data-user-id={member.id}
              data-located={selected === member.id || undefined}>{content}</div>
        })}
        {preview && !placed.has(preview.userId) && directory.has(preview.userId) &&
          <div className="org-person org-node" aria-hidden="true" data-dragging="true"
            style={{left:preview.x, top:preview.y}}><Person member={directory.get(preview.userId)!}/></div>}
      </div>
    </div>
    <div className="org-actions">
      <div role="status">{error || (first && 'Select another person to connect or disconnect.')}</div>
      {first && <IconButton label="Remove from chart" icon={Trash2} data-tooltip="above" onClick={() => remove(first.userId)}/>}
    </div>
    <Button className="org-fit" ref={fitButton} aria-label="Fit to screen" disabled={!nodes.length} onClick={fitToScreen}>
      <Maximize aria-hidden="true"/>{!mobile && 'Fit to screen'}
    </Button>
  </div>
}
