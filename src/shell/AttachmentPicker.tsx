import { IconButton } from '../design/controls'
import { useEffect, useRef, type RefObject } from 'react'
import { Paperclip, Plus } from 'lucide-react'

type FileControl = {addFiles: (files:File[]) => void; disabled:boolean}

export function AttachmentPicker({addFiles, disabled, relay}: FileControl & {relay?:boolean}) {
  const picker = useRef<HTMLInputElement>(null)
  return <>
    <input ref={picker} type="file" multiple hidden disabled={disabled} onChange={event => {
      const input = event.currentTarget
      if (input.files) addFiles(Array.from(input.files))
      input.value = ''
    }}/>
    <IconButton icon={relay ? Paperclip : Plus} label="Attach files" disabled={disabled} data-tooltip={relay ? 'above' : undefined}
      onClick={() => picker.current?.click()}/>
  </>
}

// Listen on this chat's whole surface. Drag feedback does not have to redraw
// the thread, disturb text selection, or interfere with other open chat panes.
export function useAttachmentDrop(card: RefObject<HTMLFormElement>, scope:string, {addFiles, disabled}: FileControl) {
  useEffect(() => {
    const form = card.current!
    const surface = form.closest<HTMLElement>(scope)
    if (!surface) return
    const desktop = window.matchMedia('(min-width:761px)')
    const events = new AbortController()
    const options = {signal:events.signal}
    const clear = () => form.removeAttribute('data-file-drag')
    // An inline reply has its own composer inside the main conversation.
    const nested = ({target}:DragEvent) => {
      const nearest = target instanceof Element && target.closest('.composer-card')
      return nearest && nearest !== form
    }
    surface.addEventListener('dragover', event => {
      const data = event.dataTransfer
      if (!data?.types.includes('Files')) return
      event.preventDefault()
      if (nested(event)) return clear()
      const canAttach = desktop.matches && !disabled
      data.dropEffect = canAttach ? 'copy' : 'none'
      form.toggleAttribute('data-file-drag', canAttach)
    }, options)
    surface.addEventListener('dragleave', event => {
      if (!(event.relatedTarget instanceof Node && surface.contains(event.relatedTarget))) clear()
    }, options)
    surface.addEventListener('drop', event => {
      clear()
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      if (!nested(event) && desktop.matches && !disabled) addFiles(Array.from(event.dataTransfer.files))
    }, options)
    return () => { events.abort(); clear() }
  }, [addFiles, card, disabled, scope])
}
