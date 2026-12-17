import { memo, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { Box } from 'lucide-react'
import { availableSkills, repository, searchSkills, skillLimits, type ChatSkill } from '../core'
import { OverlayPresence } from './OverlayPresence'
import { SkillPreview, useSkillPreview } from './SkillPreview'
import { SkillMenu } from './SkillMenu'

type Props = {
  userId: string
  chatId?: string
  drafts: Map<string | undefined, DocumentFragment>
  mobile: boolean
  disabled: boolean
  note: string
  openSkills: () => void
}

const getSkills = () => repository.getSnapshot().skills
const recent = new Map<string, string[]>()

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
function insert(content: string | HTMLElement) {
  const text = typeof content === 'string'
  const inserted = text ? document.execCommand('insertText', false, content)
    : document.execCommand('insertHTML', false, content.outerHTML + '&nbsp;')
  if (inserted) return
  const selection = window.getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  const fragment = document.createDocumentFragment()
  fragment.append(content)
  if (!text) fragment.append('\u00a0')
  const last = fragment.lastChild!
  range.deleteContents()
  range.insertNode(fragment)
  selection.collapse(last, last.textContent!.length)
}

export const ChatInput = memo(function ChatInput({userId, chatId, drafts, mobile, disabled, note, openSkills}: Props) {
  const editor = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const skillIcon = useRef<SVGSVGElement>(null)
  const [command, setCommand] = useState<ReturnType<typeof commandAtCaret>>(null)
  const [index, setIndex] = useState(0)
  const all = useSyncExternalStore(repository.subscribe, getSkills)
  const skills = useMemo(() => availableSkills(all, userId), [all, userId])
  const byId = useMemo(() => new Map(skills.map(skill => [skill.id, skill])), [skills])
  const preview = useSkillPreview()
  const detail = preview.chip && byId.get(preview.chip.dataset.skillId!)
  const query = command?.query
  const matches = useMemo(() => query === undefined ? [] : searchSkills(skills, query, recent.get(userId)),
    [skills, query, userId])
  const active = matches[index] ? index : 0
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
    for (const chip of editor.current!.querySelectorAll<HTMLElement>('[data-skill-id]')) {
      const skill = byId.get(chip.dataset.skillId!)
      if (!skill) chip.replaceWith('/' + chip.textContent)
      else if (chip.textContent !== skill.name) chip.lastChild!.textContent = skill.name
    }
  }, [byId, disabled])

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
    if (!skillIcon.current || !selectCommand()) return
    const chip = document.createElement('span')
    chip.contentEditable = 'false'
    chip.dataset.skillId = skill.id
    chip.className = 'chat-skill'
    chip.textContent = skill.name
    chip.id = menuId + '-insert'
    const icon = skillIcon.current.cloneNode(true)
    insert(chip)
    // Browsers can partially insert SVG markup and leave the caret before the
    // chip. Decorate the inserted node after the native undo step completes.
    const inserted = document.getElementById(chip.id)
    if (inserted) {
      inserted.removeAttribute('id')
      const label = document.createElement('span')
      label.textContent = skill.name
      inserted.replaceChildren(icon, label)
    }
    const ids = recent.get(userId) ?? []
    recent.set(userId, [skill.id, ...ids.filter(id => id !== skill.id)].slice(0, 10))
    setCommand(null)
  }

  function keys(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (visible && event.key === 'Escape') {
      event.preventDefault()
      if (matches.length) setCommand(null)
      else dismissSearch()
      return
    }
    if (visible && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === 'Tab') {
        event.preventDefault()
        if (matches.length) choose(matches[active])
        else dismissSearch()
        return
      }
      if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
        return
      }
    }
    // Enter is reserved for Send, which is unavailable until inference is connected.
    if (event.key === 'Enter' && !event.shiftKey) event.preventDefault()
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) setCommand(null)
  }

  return <div className="composer-draft">
    <div ref={editor} className="chat-editor" contentEditable={!disabled} role="textbox" aria-multiline="true"
      aria-label="Message Agent" aria-disabled={disabled} aria-describedby={note}
      aria-placeholder={chatId ? 'Reply…' : 'What would you like to work on?'}
      aria-autocomplete="list" aria-controls={visible ? menuId : undefined}
      aria-activedescendant={visible && matches.length ? menuId + '-' + active : undefined}
      onBlur={() => setCommand(null)} onKeyDown={keys}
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
        if (!disabled) insert(event.clipboardData.getData('text/plain'))
      }} />
    <OverlayPresence>
      {!visible && preview.chip && detail && <SkillPreview chip={preview.chip} skill={detail}
        onEnter={preview.cancel} onLeave={preview.dismiss}/>}
    </OverlayPresence>
    {/* Native draft editing needs an icon to clone even without a dropdown preview. */}
    {visible && matches.length > 0 && <span hidden><Box ref={skillIcon} size={14} aria-hidden="true"/></span>}
    {visible && <SkillMenu id={menuId} command={command} items={matches} active={active}
      count={skills.length} showPreview={!mobile} highlight={setIndex} choose={choose} dismiss={dismissSearch}
      manage={() => { setCommand(null); openSkills() }}/>}
  </div>
})
