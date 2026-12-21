// Save the live DOM only at edit boundaries. Normal typing stays native and
// keeps the same text nodes, selection, spell checking and IME composition.
type Point = {path:number[]; offset:number}
type Snapshot = {content:DocumentFragment; anchor:Point; focus:Point}

function point(field:HTMLElement, node:Node, offset:number):Point {
  const path:number[] = []
  while (node !== field) {
    const parent = node.parentNode!
    path.push(Array.prototype.indexOf.call(parent.childNodes, node))
    node = parent
  }
  return {path:path.reverse(), offset}
}

function snapshot(field:HTMLElement):Snapshot {
  const range = document.createRange()
  range.selectNodeContents(field)
  const content = range.cloneContents()
  // A tooltip is mounted outside the draft and only describes the live chip.
  for (const chip of content.querySelectorAll('[data-skill-id][aria-describedby]')) chip.removeAttribute('aria-describedby')
  const selection = window.getSelection()
  if (!selection?.anchorNode || !selection.focusNode ||
      !field.contains(selection.anchorNode) || !field.contains(selection.focusNode)) {
    const end = {path:[], offset:field.childNodes.length}
    return {content, anchor:end, focus:end}
  }
  const anchor = point(field,selection.anchorNode,selection.anchorOffset)
  const focus = selection.isCollapsed ? anchor : point(field,selection.focusNode,selection.focusOffset)
  return {content,anchor,focus}
}

function restore(field:HTMLElement, {content,anchor,focus}:Snapshot) {
  field.replaceChildren(content)
  const node = ({path}:Point) => path.reduce<Node>((parent,i) => parent.childNodes[i], field)
  window.getSelection()?.setBaseAndExtent(node(anchor),anchor.offset,node(focus),focus.offset)
}

// A chip and its automatically inserted separator are one editing unit.
export function previousSkill(field:HTMLElement) {
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed) return
  const {startContainer:node, startOffset:offset} = selection.getRangeAt(0)
  if (!field.contains(node)) return
  const left = node instanceof Text ? node : node.childNodes[offset - 1]
  let chip:Node | null = left
  if (left instanceof Text) {
    const length = node === left ? offset : left.length
    if (length !== 0 && (length !== 1 || left.data[0] !== '\u00a0')) return
    chip = left.previousSibling
  }
  if (!(chip instanceof HTMLElement) || !chip.dataset.skillId) return
  const range = document.createRange()
  range.selectNode(chip)
  const separator = chip.nextSibling
  if (separator instanceof Text && separator.data.startsWith('\u00a0')) range.setEnd(separator,1)
  return range
}

type Typing = {type:string; node:Node; offset:number; time:number}
const groupable = new Set(['insertText','deleteContentBackward','deleteContentForward'])

// One bounded history per mounted draft. Browser edits and application edits
// must share a timeline so a redo never replays a deleted or superseded edit.
export class DraftHistory {
  private past:Snapshot[] = []
  private future:Snapshot[] = []
  private pending?:Snapshot
  private typing?:Typing
  private composing = false

  clear() {
    this.past.length = this.future.length = 0
    this.pending = this.typing = undefined
    this.composing = false
  }

  private push(entry:Snapshot) {
    this.past.push(entry)
    if (this.past.length > 50) this.past.shift()
    this.future.length = 0
  }

  startComposition(field:HTMLElement) {
    this.composing = true
    this.typing = undefined
    this.pending = snapshot(field)
  }

  endComposition() {
    this.pending = this.typing = undefined
    this.composing = false
  }

  get isComposing() {
    return this.composing
  }

  beforeInput(field:HTMLElement, event:InputEvent) {
    const selection = window.getSelection()
    const last = this.typing
    const continuation = last && last.type === event.inputType && event.timeStamp - last.time < 1000 &&
      selection?.isCollapsed && selection.focusNode === last.node && selection.focusOffset === last.offset
    this.pending = continuation ? undefined : snapshot(field)
  }

  input(event:InputEvent) {
    if (this.pending) this.push(this.pending)
    this.pending = undefined
    const selection = window.getSelection()
    this.typing = !this.composing && groupable.has(event.inputType) && selection?.isCollapsed && selection.focusNode ?
      {node:selection.focusNode, offset:selection.focusOffset, type:event.inputType, time:event.timeStamp} : undefined
  }

  move(field:HTMLElement, redo:boolean) {
    const from = redo ? this.future : this.past
    const to = redo ? this.past : this.future
    const entry = from.pop()
    if (!entry) return
    this.pending = this.typing = undefined
    to.push(snapshot(field))
    restore(field,entry)
  }

  replace(field:HTMLElement, range:Range, value:string | HTMLElement) {
    if (!field.contains(range.commonAncestorContainer)) return
    this.pending = this.typing = undefined
    this.push(snapshot(field))
    range.deleteContents()
    if (value) {
      const fragment = document.createDocumentFragment()
      if (typeof value !== 'string') fragment.append(value)
      const text = document.createTextNode(typeof value === 'string' ? value : '\u00a0')
      fragment.append(text)
      range.insertNode(fragment)
      range.setStart(text,text.length)
      range.collapse(true)
    }
    // Keep the caret in the text before a deletion. A child index at
    // the join would point beyond the suffix once the two runs merge.
    if (range.startContainer instanceof Element) {
      const left = range.startContainer.childNodes[range.startOffset - 1]
      if (left instanceof Text) range.setStart(left,left.length)
    }
    field.normalize()
    window.getSelection()?.collapse(range.startContainer,range.startOffset)
  }
}
