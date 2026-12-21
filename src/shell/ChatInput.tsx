import { memo, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Box } from 'lucide-react'
import { matchesSkillStart, searchSkills, skillLimits, type ChatSkill } from '../core'
import { OverlayPresence } from './OverlayPresence'
import { SkillPreview, useSkillPreview } from './SkillPreview'
import { SkillMenu } from './SkillMenu'

type Props = {
  userId: string
  skills: ChatSkill[]
  chatId?: string
  drafts: Map<string | undefined, DocumentFragment>
  mobile: boolean
  disabled: boolean
  note: string
  openSkills: () => void
  addFiles: (files: File[]) => void
}

const recent = new Map<string, string[]>()
// WebKit restores the same generated trailing break on redo. Keep only weak
// references so a real line break elsewhere in the draft is never removed.
const insertionBreaks = new WeakSet<HTMLBRElement>()

// Match the text immediately before the caret, never a URL, another chip or a previous line.
function commandAtCaret(editor: HTMLElement) {
  const selection = window.getSelection()
  const node = selection?.focusNode
  if (!selection?.isCollapsed || !(node instanceof Text) || !editor.contains(node)) return null
  const end = selection.focusOffset
  const start = node.data.lastIndexOf('/', end - 1)
  if (start < 0 || start >= end || end - start > skillLimits.name + 1 ||
      (start > 0 && !/\s/.test(node.data[start - 1]))) return null
  const query = node.data.slice(start + 1, end)
  if (/[\r\n]/.test(query)) return null
  const range = new Range()
  range.setStart(node, start)
  range.setEnd(node, end)
  return {range, query}
}

// Let the browser group each replacement into a single undo step. Only serialize
// a chip built from textContent here, never markup from a user or the clipboard.
function insert(content: string | HTMLElement, lineBreak = false) {
  const text = typeof content === 'string'
  const inserted = text ? document.execCommand('insertText', false, content)
    : document.execCommand('insertHTML', false, (lineBreak ? '<br>' : '') + content.outerHTML + '&nbsp;')
  if (inserted) return
  const selection = window.getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  const fragment = document.createDocumentFragment()
  if (lineBreak) fragment.append(document.createElement('br'))
  fragment.append(content)
  if (!text) fragment.append('\u00a0')
  const last = fragment.lastChild!
  range.deleteContents()
  range.insertNode(fragment)
  selection.collapse(last, last.textContent!.length)
}

// Insertion appends one nonbreaking space. Include only that separator in
// the chip's undoable deletion, leaving typed spaces and selections native.
function deletePreviousSkill(field: HTMLElement) {
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed) return false
  const range = selection.getRangeAt(0)
  const {startContainer: node, startOffset: offset} = range
  if (!field.contains(node)) return false
  // A caret after the separator may be inside the text node or at the
  // equivalent boundary in its parent (notably on virtual keyboards).
  const left = node instanceof Text ? node : node.childNodes[offset - 1]
  let chip: Node | null = left
  if (left instanceof Text) {
    const length = node === left ? offset : left.length
    if (length !== 0 && (length !== 1 || left.data[0] !== '\u00a0')) return false
    chip = left.previousSibling
  }
  if (!(chip instanceof HTMLElement) || !chip.dataset.skillId) return false

  range.selectNode(chip)
  const separator = chip.nextSibling
  if (separator instanceof Text && separator.data.startsWith('\u00a0')) range.setEnd(separator, 1)
  // Keep the removal on the same native undo stack as insertion and typing.
  if (!document.execCommand('delete')) {
    range.deleteContents()
    range.collapse(true)
    field.dispatchEvent(new InputEvent('input', {bubbles:true, inputType:'deleteContentBackward'}))
  }
  return true
}

export const ChatInput = memo(function ChatInput({userId, chatId, drafts, mobile, disabled, note, openSkills, addFiles, skills}: Props) {
  const editor = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const skillIcon = useRef<SVGSVGElement>(null)
  const tabSelection = useRef<{range:Range; backward:boolean}>()
  const [command, setCommand] = useState<ReturnType<typeof commandAtCaret>>(null)
  const [index, setIndex] = useState(0)
  const byId = useMemo(() => new Map(skills.map(skill => [skill.id, skill])), [skills])
  const preview = useSkillPreview()
  const detail = preview.chip && byId.get(preview.chip.dataset.skillId!)
  const query = command?.query
  const matches = useMemo(() => query === undefined ? [] : searchSkills(skills, query, recent.get(userId)),
    [skills, query, userId])
  const showManage = useMemo(() => matches.length > 0 && !matchesSkillStart(matches, query ?? ''), [matches, query])
  const optionCount = matches.length + Number(showManage)
  const active = index < optionCount ? index : 0
  const visible = !disabled && command !== null

  // Observe the natural editor, never the animated wrapper. A CSS transition
  // interpolates and reverses from the visible height without per-key reads.
  useLayoutEffect(() => {
    const field = editor.current!
    const draft = field.parentElement!
    const observer = new ResizeObserver(([entry]) => {
      const height = entry.contentRect.height ? entry.contentRect.height + 'px' : ''
      if (draft.style.height !== height) draft.style.height = height
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [])

  // Some virtual keyboards send an editing intent instead of a keydown.
  // A physical Shift+Enter uses insertLineBreak and remains a newline.
  useLayoutEffect(() => {
    const field = editor.current!
    function beforeInput(event: InputEvent) {
      if (event.inputType === 'deleteContentBackward' && event.cancelable && !event.isComposing) {
        if (deletePreviousSkill(field)) event.preventDefault()
      } else if (event.inputType === 'insertParagraph' && !event.isComposing) {
        event.preventDefault()
      }
    }
    field.addEventListener('beforeinput', beforeInput)
    return () => field.removeEventListener('beforeinput', beforeInput)
  }, [editor])

  // The browser owns the editable DOM, selection and undo stack. Only move
  // nodes to the in-memory draft when leaving a chat, never on each keystroke.
  useLayoutEffect(() => {
    const field = editor.current!
    const saved = drafts.get(chatId)
    if (saved) {
      field.append(saved)
      drafts.delete(chatId)
    }
    return () => {
      if (!field.textContent) return
      const fragment = document.createDocumentFragment()
      fragment.append(...Array.from(field.childNodes))
      drafts.set(chatId, fragment)
    }
  }, [chatId, drafts])

  useLayoutEffect(() => {
    if (disabled) setCommand(null)
    const field = editor.current!
    for (const chip of field.querySelectorAll<HTMLElement>('[data-skill-id]')) {
      const skill = byId.get(chip.dataset.skillId!)
      if (!skill) chip.replaceWith('/' + chip.textContent)
      else if (chip.textContent !== skill.name) chip.lastChild!.textContent = skill.name
    }
    // A trailing <br> can coexist with a text node even when it matches
    // :only-child. Native edits, restored drafts and resets all change this DOM.
    function syncDraft(changes?: MutationRecord[]) {
      const tail = field.lastChild
      if (tail instanceof HTMLBRElement && insertionBreaks.has(tail)) tail.remove()
      const first = field.firstChild
      field.toggleAttribute('data-empty', !first || (!first.nextSibling &&
        (first.nodeName === 'BR' || first.nodeValue === '')))
      if (!changes || changes.some(change => change.type === 'childList')) {
        // Undo and redo can restore the original insertion markup.
        for (const chip of field.querySelectorAll<HTMLElement>('[data-skill-id]')) {
          if (chip.contentEditable !== 'false') chip.contentEditable = 'false'
        }
      }
    }
    syncDraft()
    const observer = new MutationObserver(syncDraft)
    observer.observe(field, {childList:true, characterData:true, subtree:true})
    return () => observer.disconnect()
  }, [byId, disabled, editor])

  function refresh() {
    preview.dismiss()
    setCommand(commandAtCaret(editor.current!))
    setIndex(0)
  }

  // Select only the slash and query, including when surrounded by text or tags.
  function selectCommand() {
    const field = editor.current
    const selection = window.getSelection()
    if (!field || !selection || !command || command.range.collapsed ||
        !field.contains(command.range.startContainer) || !field.contains(command.range.endContainer)) return false
    field.focus({preventScroll:true})
    selection.removeAllRanges()
    selection.addRange(command.range)
    return true
  }

  function dismissSearch() {
    if (selectCommand() && !document.execCommand('delete')) command?.range.deleteContents()
    setCommand(null)
  }

  function choose(skill: ChatSkill) {
    if (!command || !skillIcon.current || !selectCommand()) return
    const field = editor.current!
    const {range} = command
    // Firefox otherwise moves a lone newline after the inserted skill. Keep
    // the break in the same undo step as the replacement.
    const {startContainer, startOffset} = range
    const previous = startOffset ? startContainer : startContainer.previousSibling
    const offset = startOffset || previous?.textContent?.length || 0
    const lineBreak = previous instanceof Text && previous.data[offset - 1] === '\n'
    if (lineBreak) range.setStart(previous, offset - 1)
    const atEnd = range.endContainer === field.lastChild && range.endOffset === field.lastChild.textContent?.length
    const chip = document.createElement('span')
    chip.dataset.skillId = skill.id
    chip.className = 'chat-skill'
    chip.textContent = skill.name
    chip.id = menuId + '-insert'
    const icon = skillIcon.current.cloneNode(true)
    insert(chip, lineBreak)
    // Drop only a browser-added trailing break, never a user-entered line.
    if (atEnd && field.lastChild instanceof HTMLBRElement) insertionBreaks.add(field.lastChild)
    // Browsers can partially insert SVG markup and leave the caret before the
    // chip. Decorate the inserted node after the native undo step completes.
    const inserted = document.getElementById(chip.id)
    if (inserted) {
      // WebKit strips contenteditable during insertion and re-applies it on
      // undo. Set it only on the live node, after the native editing step.
      inserted.contentEditable = 'false'
      inserted.removeAttribute('id')
      const label = document.createElement('span')
      label.textContent = skill.name
      inserted.replaceChildren(icon, label)
    }
    const ids = recent.get(userId) ?? []
    recent.set(userId, [skill.id, ...ids.filter(id => id !== skill.id)].slice(0, 10))
    setCommand(null)
  }

  function manage() {
    if (!command) return
    // Restore the native selection when the user returns from editing settings.
    const field = editor.current!
    const {range} = command
    field.addEventListener('focus', () => {
      if (field.contains(range.endContainer)) window.getSelection()?.collapse(range.endContainer, range.endOffset)
    }, {once:true})
    setCommand(null)
    openSkills()
  }

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (visible && event.key === 'Escape') {
      event.preventDefault()
      if (matches.length) setCommand(null)
      else dismissSearch()
      return
    }
    if (visible && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (showManage && active === matches.length && (event.key === 'Tab' || event.key === 'Enter')) {
        event.preventDefault()
        manage()
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        if (matches.length) {
          // Completion edits the draft in place. Show the ring again on keyboard re-entry.
          if (!mobile) event.currentTarget.dataset.skillInserted = ''
          choose(matches[active])
        } else dismissSearch()
        return
      }
      if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + optionCount) % optionCount)
        return
      }
    }
    // WebKit clears the DOM selection before blur. Save it only for a Tab
    // that leaves the editor, after handling inline skill completion.
    if (event.key === 'Tab') {
      const selection = window.getSelection()
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null
      if (range && event.currentTarget.contains(range.commonAncestorContainer)) {
        const backward = selection?.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset
        tabSelection.current = {range:range.cloneRange(), backward}
      }
    }
    // WebKit can report Shift+Enter as insertParagraph, the mobile Send intent.
    if (event.key === 'Enter' && event.shiftKey && !disabled) {
      event.preventDefault()
      document.execCommand('insertLineBreak')
      return
    }
    if (event.key === 'Enter') event.preventDefault()
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) setCommand(null)
  }

  return <div className="composer-draft">
    <div ref={editor} className="chat-editor" contentEditable={!disabled} role="textbox" aria-multiline="true"
      aria-label="Message Agent" aria-disabled={disabled} aria-describedby={note}
      aria-placeholder={chatId ? 'Reply…' : 'Ask anything. / skills'}
      aria-autocomplete="list" aria-controls={visible ? menuId : undefined}
      aria-activedescendant={visible && matches.length ? menuId + '-' + active : undefined}
      onFocus={event => {
        const saved = tabSelection.current
        tabSelection.current = undefined
        if (!saved || !document.documentElement.hasAttribute('data-keyboard')) return
        const {range, backward} = saved
        if (!event.currentTarget.contains(range.commonAncestorContainer)) return
        const {startContainer, startOffset, endContainer, endOffset} = range
        const selection = window.getSelection()
        if (backward) selection?.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset)
        else selection?.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
      }}
      onBlur={event => {
        delete event.currentTarget.dataset.skillInserted
        setCommand(null)
      }} onKeyDown={keys}
      onPointerOver={visible ? undefined : preview.enter} onPointerOut={preview.leave}
      onClick={event => {
        if (preview.tap(event.target)) setCommand(null)
        else refresh()
      }} onCompositionEnd={refresh}
      onInput={event => {
        if (!(event.nativeEvent as InputEvent).isComposing) refresh()
      }}
      onDrop={event => event.preventDefault()}
      onPaste={event => {
        event.preventDefault()
        if (disabled) return
        const data = event.clipboardData
        // Some mobile browsers expose a copied image only as a clipboard item.
        const files = data.files.length ? Array.from(data.files)
          : Array.from(data.items, item => item.getAsFile()).filter((file): file is File => !!file)
        if (files.length) addFiles(files)
        else {
          const text = data.getData('text/plain')
          if (text) insert(text)
        }
      }} />
    <OverlayPresence>
      {!visible && preview.chip && detail && <SkillPreview chip={preview.chip} skill={detail}
        onEnter={preview.cancel} onLeave={preview.dismiss}/>}
    </OverlayPresence>
    {/* Native draft editing needs an icon to clone even without a dropdown preview. */}
    {visible && matches.length > 0 && <span hidden><Box ref={skillIcon} size={14} aria-hidden="true"/></span>}
    {visible && <SkillMenu id={menuId} command={command} items={matches} active={active}
      count={skills.length} showPreview={!mobile} highlight={setIndex} choose={choose} dismiss={dismissSearch}
      showManage={showManage} manage={manage}/>}
  </div>
})
