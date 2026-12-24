import { isComposingKey } from '../../design/keyboard'
import { keyboardInput } from '../../design/focus'
import { DraftHistory, previousSkill } from './draftEditing'
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Box } from 'lucide-react'
import { matchesSkillStart, searchSkills, skillLimits, type ChatSkill } from '../../core'
import { OverlayPresence } from '../../shell/OverlayPresence'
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

export const ChatInput = memo(function ChatInput({userId, chatId, drafts, mobile, disabled, note, openSkills, addFiles, skills}: Props) {
  const editor = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const [history] = useState(() => new DraftHistory())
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

  const dismissPreview = preview.dismiss
  const refresh = useCallback(() => {
    dismissPreview()
    setCommand(commandAtCaret(editor.current!))
    setIndex(0)
  }, [dismissPreview])

  // Arrow keys and touch selection handles can move the caret without a click or edit.
  useLayoutEffect(() => {
    if (!command) return
    const {range} = command
    function followSelection() {
      const selection = window.getSelection()
      if (history.isComposing || !selection || document.activeElement !== editor.current) return
      if (!selection.isCollapsed || selection.focusNode !== range.endContainer || selection.focusOffset !== range.endOffset) refresh()
    }
    document.addEventListener('selectionchange', followSelection)
    return () => document.removeEventListener('selectionchange', followSelection)
  }, [command, history, refresh])

  // Native beforeinput also covers mobile keyboards and the browser's Edit
  // menu. Never turn intermediate composition updates into separate edits.
  useLayoutEffect(() => {
    if (disabled) return
    const field = editor.current!
    const events = new AbortController()
    const options = {signal:events.signal}
    // WebKit reports a physical Shift+Enter as insertParagraph. Preserve
    // its native caret placement while ignoring the mobile Send intent.
    let lineBreak = false
    field.addEventListener('keydown', event => {
      lineBreak = event.key === 'Enter' && event.shiftKey
    }, options)
    field.addEventListener('compositionstart', () => history.startComposition(field), options)
    field.addEventListener('compositionend', () => history.endComposition(), options)
    field.addEventListener('blur', () => {
      lineBreak = false
      history.endComposition()
    }, options)
    field.addEventListener('beforeinput', event => {
      const type = event.inputType
      const softBreak = lineBreak
      lineBreak = false
      if (history.isComposing || event.isComposing) return
      if (event.cancelable) {
        if (type === 'historyUndo' || type === 'historyRedo') {
          event.preventDefault()
          history.move(field, type === 'historyRedo')
          refresh()
          return
        }
        if (type === 'deleteContentBackward') {
          const chip = previousSkill(field)
          if (chip) {
            event.preventDefault()
            history.replace(field,chip,'')
            refresh()
            return
          }
        }
        if (type === 'insertParagraph' && !softBreak) {
          event.preventDefault()
          return
        }
      }
      history.beforeInput(field,event)
    }, options)
    field.addEventListener('input', event => {
      if (event instanceof InputEvent) history.input(event)
    }, options)
    return () => events.abort()
  }, [disabled,history,refresh])

  // Move the browser-owned nodes only when leaving this chat.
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
    // Do not let undo resurrect a skill that was renamed or revoked.
    history.clear()
    if (disabled) setCommand(null)
    const field = editor.current!
    for (const chip of field.querySelectorAll<HTMLElement>('[data-skill-id]')) {
      const skill = byId.get(chip.dataset.skillId!)
      if (!skill) chip.replaceWith('/' + chip.textContent)
      else if (chip.textContent !== skill.name) chip.lastChild!.textContent = skill.name
    }
    // A trailing <br> can coexist with a text node even when it matches
    // :only-child. Native edits, restored drafts and resets all change this DOM.
    function syncDraft() {
      const first = field.firstChild
      field.toggleAttribute('data-empty', !first || (!first.nextSibling &&
        (first.nodeName === 'BR' || first.nodeValue === '')))
    }
    syncDraft()
    const observer = new MutationObserver(syncDraft)
    observer.observe(field, {childList:true, characterData:true, subtree:true})
    return () => observer.disconnect()
  }, [byId, disabled, history])

  function replaceSelection(value:string) {
    const selection = window.getSelection()
    if (!selection?.rangeCount) return
    history.replace(editor.current!,selection.getRangeAt(0),value)
    refresh()
  }

  function replaceCommand(value:string | HTMLElement) {
    if (!command || command.range.collapsed || !editor.current?.contains(command.range.commonAncestorContainer)) return false
    editor.current.focus({preventScroll:true})
    history.replace(editor.current,command.range,value)
    setCommand(null)
    return true
  }

  function dismissSearch() {
    replaceCommand('')
  }

  function choose(skill: ChatSkill) {
    if (!skillIcon.current) return
    const chip = document.createElement('span')
    chip.dataset.skillId = skill.id
    chip.className = 'chat-skill'
    chip.contentEditable = 'false'
    const label = document.createElement('span')
    label.textContent = skill.name
    chip.append(skillIcon.current.cloneNode(true),label)
    if (!replaceCommand(chip)) return
    const ids = recent.get(userId) ?? []
    recent.set(userId, [skill.id, ...ids.filter(id => id !== skill.id)].slice(0, 10))
  }

  function manage() {
    if (!command) return
    const field = editor.current!
    const {range} = command
    setCommand(null)
    openSkills()
    // Register after the dialog mounts. Its initial Strict Mode remount can
    // briefly return focus and consume the listener before the real close.
    queueMicrotask(() => field.addEventListener('focus', () => {
      if (field.contains(range.endContainer)) window.getSelection()?.collapse(range.endContainer, range.endOffset)
    }, {once:true}))
  }

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled || isComposingKey(event.nativeEvent)) return
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase()
      if (key === 'z' || (key === 'y' && event.ctrlKey && !event.shiftKey)) {
        event.preventDefault()
        history.move(event.currentTarget,event.shiftKey || key === 'y')
        refresh()
        return
      }
    }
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
        if (matches.length) choose(matches[active])
        else dismissSearch()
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
    if (event.key === 'Enter' && !event.shiftKey) event.preventDefault()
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
        if (!saved || !keyboardInput()) return
        const {range, backward} = saved
        if (!event.currentTarget.contains(range.commonAncestorContainer)) return
        const {startContainer, startOffset, endContainer, endOffset} = range
        const selection = window.getSelection()
        if (backward) selection?.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset)
        else selection?.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
      }}
      onBlur={() => setCommand(null)} onKeyDown={keys}
      onPointerOver={visible ? undefined : preview.enter} onPointerOut={preview.leave}
      onClick={event => {
        if (preview.tap(event.target)) setCommand(null)
        else refresh()
      }} onCompositionEnd={refresh}
      onInput={event => {
        if (!history.isComposing && !(event.nativeEvent as InputEvent).isComposing) refresh()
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
          if (text) replaceSelection(text.replace(/\r\n?/g,'\n'))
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
