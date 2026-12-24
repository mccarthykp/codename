import { isComposingKey } from '../../design/keyboard'
import { keyboardInput } from '../../design/focus'
import { IconButton } from '../../design/controls'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type ChangeEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Smile } from 'lucide-react'
import type { Reactions } from '../../core'
import { useEmojiTone } from './relayPreferences'
import { OverlayPresence, useOverlayFade } from '../../shell/OverlayPresence'
import { followPopupAnchor } from '../../shell/popupAnchor'
import { WorkspaceTooltip } from '../../shell/WorkspaceTooltip'
import './emoji.css'

type Catalog = typeof import('./EmojiPicker')
type Options = {
  userId:string
  input:RefObject<HTMLTextAreaElement>
  value:string
  change:(value:string) => void
  autoConvert:boolean
  disabled?:boolean
}

const shortcuts = new Map<string, never>()

function Popup({id, anchor, picker, close, children}: {
  id:string; anchor:RefObject<HTMLElement>; picker:boolean; close:() => void; children:ReactNode
}) {
  const menu = useRef<HTMLDivElement>(null)
  const active = useOverlayFade(menu)
  useLayoutEffect(() => {
    const root = menu.current!
    if (!active || !anchor.current) return
    const style = getComputedStyle(root)
    return followPopupAnchor(root, anchor, (box, {left,top,width,height,gap}) => {
      // Include the frame, panel padding and dividers between the nine
      // categories. Only the category strip scrolls when space is tight.
      const row = parseFloat(style.getPropertyValue('--menu-row-height'))
      const inset = parseFloat(style.getPropertyValue('--menu-padding'))
      const frame = parseFloat(style.getPropertyValue('--frame-width'))
      const size = Math.min(picker ? row * 9 + inset * 2 + frame * 10 : 288, width)
      // A phone keyboard can shrink the viewport before the log catches up.
      const above = Math.min(height, box.top - top - gap)
      const below = Math.min(height, top + height - box.bottom - gap)
      const up = above >= Math.min(340, below)
      root.style.width = size + 'px'
      root.style.left = Math.max(left, Math.min(box.left, left + width - size)) + 'px'
      root.style.top = (top + (up ? above : height - below)) + 'px'
      root.style.transform = up ? 'translateY(-100%)' : ''
      root.style.setProperty('--menu-room', Math.max(0, up ? above : below) + 'px')
    })
  }, [anchor, active, picker])

  useEffect(() => {
    if (!active || !picker) return
    function dismiss(event:Event) {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !anchor.current?.contains(target)) close()
    }
    function escape(event:globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close()
      anchor.current?.focus({preventScroll:true})
    }
    const events = new AbortController()
    const options = {signal:events.signal, capture:true}
    document.addEventListener('pointerdown',dismiss,options)
    document.addEventListener('focusin',dismiss,options)
    document.addEventListener('keydown',escape,options)
    return () => events.abort()
  }, [anchor, active, picker, close])

  return createPortal(<>
    <div ref={menu} className={'search-menu ' + (picker ? 'emoji-palette' : 'emoji-suggestions')}
      id={id} role={picker ? 'dialog' : 'listbox'} aria-label={picker ? 'Emoji picker' : 'Emoji suggestions'}
      onMouseDown={picker ? undefined : event => event.preventDefault()}>
      {children}
    </div>
    {active && picker && <div className="emoji-hints"><WorkspaceTooltip root={menu} assigned={shortcuts}/></div>}
  </>, document.body)
}

function useCatalog(requested = true) {
  const [catalog, setCatalog] = useState<Catalog>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!requested || catalog || failed) return
    let live = true
    import('./EmojiPicker').then(data => { if (live) setCatalog(data) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [requested, catalog, failed])
  return {catalog, failed}
}

type PaletteProps = {
  catalog?:Catalog; failed:boolean; tone:number; changeTone:(tone:number) => void
  choose:(glyph:string) => void
  reaction?:{userId:string; reactions?:Reactions}
}
function Palette({catalog, failed, ...props}:PaletteProps) {
  if (failed) return <p role="alert">Emoji are unavailable. Reload to try again.</p>
  if (!catalog) return <p role="status">Loading emoji…</p>
  return <catalog.EmojiPicker {...props}/>
}

// Only the open message owns a popup. Keep it mounted while reactions change.
export function ReactionPicker({id, anchor, userId, reactions, choose, close}: {
  id:string; anchor:RefObject<HTMLButtonElement>; userId:string; reactions?:Reactions; choose:(glyph:string) => void; close:() => void
}) {
  const [tone, changeTone] = useEmojiTone(userId)
  const catalog = useCatalog()
  return <Popup id={id} anchor={anchor} picker close={close}>
    <Palette {...catalog} tone={tone} changeTone={changeTone} choose={choose} reaction={{userId, reactions}}/>
  </Popup>
}

// Keep draft text and cursor positions local to this editor while the catalog loads.
export function useEmoji({userId, input, value, change, autoConvert, disabled}: Options) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const insertAt = useRef<number>()
  const tabSelection = useRef<Parameters<HTMLTextAreaElement['setSelectionRange']>>()
  const [picker, setPicker] = useState(false)
  const [tone, setTone] = useEmojiTone(userId)
  const [caret, setCaret] = useState(-1)
  const dismiss = useCallback(() => { setPicker(false); setCaret(-1) }, [])
  const [index, setIndex] = useState(0)
  const selected = useRef<HTMLButtonElement>(null)
  const pending = useRef(false)
  // Load the catalog on first picker use or on a potential shortcode, including paste.
  const {catalog, failed} = useCatalog(picker || (!disabled && caret >= 0 && value.lastIndexOf(':', caret - 1) >= Math.max(0, caret - 66)))

  const hint = useMemo(() => disabled || picker || caret < 0 ? undefined :
    catalog?.suggestions(value, caret, tone), [disabled, picker, value, caret, tone, catalog])
  const active = hint && index < hint.items.length ? index : 0
  useLayoutEffect(() => { selected.current?.scrollIntoView({block:'nearest'}) }, [hint, active])
  useLayoutEffect(() => {
    if (disabled) {
      setPicker(false)
      setCaret(-1)
    } else if (insertAt.current !== undefined) {
      const pos = insertAt.current
      input.current?.setSelectionRange(pos, pos)
    }
    insertAt.current = undefined
    tabSelection.current = undefined
  }, [value, picker, disabled, input])

  const replace = useCallback((text:string, start:number, end:number, glyph:string) => {
    const field = input.current!
    const next = text.slice(0,start) + glyph + text.slice(end)
    if (field.maxLength >= 0 && next.length > field.maxLength) return false
    insertAt.current = start + glyph.length
    dismiss()
    change(next)
    field.focus({preventScroll:true})
    return true
  }, [input, dismiss, change])

  useLayoutEffect(() => {
    // A pasted code may arrive before the lazy import resolves.
    if (catalog && pending.current && input.current) {
      pending.current = false
      const found = catalog.suggestions(value, input.current.selectionStart, tone, true)
      if (found && !disabled && autoConvert && document.activeElement === input.current) {
        replace(value, found.start, found.end, found.items[0].glyph)
      }
    }
  }, [catalog, input, value, tone, disabled, autoConvert, replace])

  function onChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const {value:text, selectionStart:start} = event.currentTarget
    const native = event.nativeEvent as InputEvent
    pending.current = false
    if (autoConvert && !native.isComposing && native.inputType?.startsWith('insert') && text[start - 1] === ':') {
      pending.current = !catalog
      const found = catalog?.suggestions(text, start, tone, true)
      if (found && replace(text, found.start, found.end, found.items[0].glyph)) return
    }
    setIndex(0)
    setCaret(native.isComposing ? -1 : start)
    change(text)
  }

  function restoreSelection() {
    const field = input.current
    const saved = tabSelection.current
    if (!field || !saved || document.activeElement !== field) return
    tabSelection.current = undefined
    if (!keyboardInput()) return
    const [start, end, direction] = saved
    if (field.selectionStart !== start || field.selectionEnd !== end || field.selectionDirection !== direction) {
      field.setSelectionRange(start, end, direction)
    }
    trackCaret()
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    restoreSelection()
    if (!hint || isComposingKey(event.nativeEvent) || event.shiftKey || event.altKey ||
      event.ctrlKey || event.metaKey) return
    switch (event.key) {
      case 'Escape':
        event.stopPropagation()
        setCaret(-1)
        break
      case 'ArrowDown':
      case 'ArrowUp':
        setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + hint.items.length) % hint.items.length)
        break
      case 'Enter':
      case 'Tab':
        replace(value, hint.start, hint.end, hint.items[active].glyph)
        break
      default: return
    }
    event.preventDefault()
  }

  function trackCaret() {
    const field = input.current!
    setCaret(field.selectionStart === field.selectionEnd ? field.selectionStart : -1)
  }

  return {
    onKeyDown, onChange,
    textareaProps: {
      'aria-autocomplete':'list' as const,
      'aria-controls':hint ? id : undefined,
      'aria-activedescendant':hint ? id + '-' + active : undefined,
      onFocus:() => {
        // WebKit resets textarea selections after focus handlers run. Restore
        // on the next task, or before the next keystroke if it arrives first.
        if (!keyboardInput()) tabSelection.current = undefined
        if (tabSelection.current) window.setTimeout(restoreSelection, 0)
        else trackCaret()
      },
      onSelect:trackCaret,
      onBlur:() => {
        const field = input.current
        tabSelection.current = field && keyboardInput()
          ? [field.selectionStart, field.selectionEnd, field.selectionDirection] : undefined
        setCaret(-1)
      },
    },
    button: <>
      <IconButton icon={Smile} ref={button} className="emoji-button" label="Add emoji" disabled={disabled}
        aria-expanded={picker} aria-controls={picker ? id + '-picker' : undefined} aria-haspopup="dialog"
        onClick={() => setPicker(open => !open)}/>
      <OverlayPresence>
        {picker && <Popup id={id + '-picker'} anchor={button} picker close={dismiss}>
          <Palette catalog={catalog} failed={failed} tone={tone} changeTone={setTone} choose={glyph => {
            const field = input.current!
            replace(value, field.selectionStart, field.selectionEnd, glyph)
          }}/>
        </Popup>}
      </OverlayPresence>
      <OverlayPresence>
        {hint && <Popup id={id} anchor={input} picker={false} close={dismiss}>
          <div className="overlay-scroll">
            {hint.items.map(({glyph,label}, i) => <button type="button" role="option" tabIndex={-1} key={label}
              ref={i === active ? selected : undefined} id={id + '-' + i} aria-selected={i === active} data-highlighted={i === active}
              onPointerMove={event => { if (event.pointerType === 'mouse') setIndex(i) }}
              onClick={() => replace(value, hint.start, hint.end, glyph)}>
              <span aria-hidden="true">{glyph}</span>{label}
            </button>)}
          </div>
        </Popup>}
      </OverlayPresence>
    </>,
  }
}
