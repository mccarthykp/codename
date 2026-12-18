import { ArrowUp, Plus } from 'lucide-react'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { connectedWorkspaceModel, enabledEfforts, permissionSource, repository, availableSkills, isSkillio, isWorkspaceAdmin, type AgentChat, type EffortLevel, type State } from '../core'
import { AgentConversation, useThinking } from './AgentConversation'
import { ChatInput, readPrompt } from './ChatInput'
import { canAnimate, play, seconds } from './motion'
import { AgentPicker } from './AgentPicker'
import { DraftAttachment } from './DraftAttachment'

type Attachment = {id: string; file: File}

type Props = {
  state: State
  userId: string
  chat?: AgentChat
  pane?: boolean
  mobile?: boolean
  openChat: (id: string) => void
  openSkills: () => void
}

// An empty selection means codename. Workspace model IDs are always nonempty.
export const AgentComposer = memo(function AgentComposer({state, userId, chat, openChat, pane, mobile = false, openSkills}: Props) {
  const note = useId()
  const chatId = chat?.id
  const field = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLFormElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const before = useRef<DOMRect>()
  const restoreFocus = useRef(false)
  const [tagged, setTagged] = useState(false)
  const [saving, setSaving] = useState(false)
  const thinking = useThinking(chat)
  const personal = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().skills)
  const shared = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().workspaceSkills)
  const admin = isWorkspaceAdmin(state, userId)
  const candidates = useSyncExternalStore(repository.subscribe, () => admin ? repository.getSnapshot().skillCandidates : undefined)
  const skills = useMemo(() => availableSkills(personal, userId, shared, candidates), [personal, userId, shared, candidates])
  const hasSkillio = skills.some(isSkillio)
  const drafts = useRef(new Map<string | undefined, DocumentFragment>())
  const picker = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState(() => new Map<string | undefined, Attachment[]>())
  const attachments = files.get(chatId) ?? []
  const [error, setError] = useState('')
  const choice = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().agentModelChoices[userId])
  const preference = useSyncExternalStore(repository.subscribe, () => repository.getSnapshot().agentEffortChoices[userId])
  const codename = permissionSource(state, userId, 'codenameModel')
  const workspace = permissionSource(state, userId, 'workspaceModel')
  const config = workspace ? connectedWorkspaceModel(state.workspaceModel) : null
  const selected = choice && config?.models.includes(choice) ? choice : codename ? '' : config?.models[0]
  const levels = selected && config ? enabledEfforts(config) : []
  const effort = preference && levels.includes(preference) ? preference : levels.includes('medium') ? 'medium' : levels[0]
  const delegated = pane && (codename === 'delegated' || workspace === 'delegated')

  const canAttach = selected !== undefined && !saving
  const canSend = selected !== undefined && hasSkillio && tagged && !saving && !thinking

  const updateFiles = useCallback((change: (draft: Attachment[]) => Attachment[]) => {
    setFiles(before => {
      const items = change(before.get(chatId) ?? [])
      const next = new Map(before)
      if (items.length) next.set(chatId, items)
      else next.delete(chatId)
      return next
    })
  }, [chatId])

  const addFiles = useCallback((items: File[]) => {
    if (!canAttach || !items.length) return
    const added = items.map(file => ({id:crypto.randomUUID(), file}))
    updateFiles(draft => [...draft, ...added])
  }, [canAttach, updateFiles])

  // Phone keyboards can cover the bottom of the layout without changing dvh.
  // Keep the composer and its Send button inside the visible part of the chat.
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!mobile || !viewport) return
    const chat = card.current!.closest<HTMLElement>('.agent-chat')!
    const update = () => {
      const inset = viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0
      if (inset) chat.style.paddingBottom = inset + 'px'
      else chat.style.removeProperty('padding-bottom')
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      chat.style.removeProperty('padding-bottom')
    }
  }, [mobile])

  // Listen on this chat's surface, including its padding and the side pane
  // header. A file drag never needs to re-render the chat or move the caret.
  useEffect(() => {
    if (mobile) return
    const form = card.current!
    const surface = form.closest<HTMLElement>(pane ? '#agent-panel' : '.work-body')!
    const events = new AbortController()
    const options = {signal:events.signal}
    const clear = () => form.removeAttribute('data-file-drag')
    surface.addEventListener('dragover', event => {
      const data = event.dataTransfer
      if (!data?.types.includes('Files')) return
      event.preventDefault()
      data.dropEffect = canAttach ? 'copy' : 'none'
      if (canAttach) form.toggleAttribute('data-file-drag', true)
    }, options)
    surface.addEventListener('dragleave', event => {
      if (!(event.relatedTarget instanceof Node && surface.contains(event.relatedTarget))) clear()
    }, options)
    surface.addEventListener('drop', event => {
      clear()
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      addFiles(Array.from(event.dataTransfer.files))
    }, options)
    return () => { events.abort(); clear() }
  }, [addFiles, canAttach, mobile, pane])

  // The empty page starts centered. Measure only the first send and let the
  // final flex layout own the reply position, including during pane resizes.
  useLayoutEffect(() => {
    if (restoreFocus.current) field.current?.focus({preventScroll:true})
    restoreFocus.current = false
    const start = before.current
    before.current = undefined
    if (!start || !chatId) return
    const node = card.current!
    const end = node.getBoundingClientRect()
    const offset = start.top - end.top
    const duration = seconds(node, '--agent-spread-ms')
    const move = play(node, {
      transform:['translateY(' + offset + 'px)', 'translateY(0)'],
      width:[start.width + 'px', end.width + 'px'],
    }, duration, 'out')
    const fade = play(mark.current!, {
      transform:['translate(-50%, ' + offset + 'px)', 'translate(-50%, ' + offset + 'px)'],
      opacity:['0.055', '0'],
    }, duration * .75, 'out')
    return () => { move(); fade() }
  }, [chatId])

  async function send(event: FormEvent) {
    event.preventDefault()
    const editor = field.current
    if (!editor || !canSend) return
    const id = chatId ?? crypto.randomUUID()
    const focused = document.activeElement === editor
    setError('')
    setSaving(true)
    try {
      // The local demo records names only. File contents never enter the repository.
      await repository.execute(userId, {type:'sendSkillio', chatId:id, model:selected, parts:readPrompt(editor),
        attachments:attachments.map(({file}) => file.name)})
      if (attachments.length) updateFiles(() => [])
      if (field.current !== editor) return
      if (!chatId && !pane && canAnimate()) before.current = card.current!.getBoundingClientRect()
      editor.replaceChildren()
      setTagged(false)
      if (!chatId) {
        restoreFocus.current = focused
        openChat(id)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your message.')
    } finally {
      setSaving(false)
    }
  }

  async function select(model: string, effort?: EffortLevel) {
    setError('')
    try {
      if (!model) await repository.execute(userId, {type:'chooseAgentModel', provider:'codename'})
      else if (config) await repository.execute(userId, {type:'chooseAgentModel', provider:config.provider, model, effort})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your selection.')
    }
  }

  return <>
    {chat && <AgentConversation key={chat.id} chat={chat} thinking={thinking}/>}
    <div className="agent-composer">
      {!pane && <span className="composer-mark" ref={mark} aria-hidden="true"/>}
      <form ref={card} className="composer-card" role="group" aria-label="Chat input" aria-busy={saving} onSubmit={send}>
        {attachments.length > 0 && <div className="draft-files overlay-scroll" role="group" aria-label="Attachments">
          {attachments.map(({id, file}) => <DraftAttachment key={id} file={file} disabled={saving}
            remove={() => updateFiles(draft => draft.filter(item => item.id !== id))}/>)}
        </div>}
        <ChatInput key={chatId} mobile={mobile} userId={userId} chatId={chatId} drafts={drafts.current} note={note}
          editor={field} skills={skills} ready={setTagged} addFiles={addFiles} disabled={selected === undefined} openSkills={openSkills}/>
        <div className="composer-tools">
          <input ref={picker} type="file" multiple hidden disabled={!canAttach}
            onChange={event => {
              const input = event.currentTarget
              if (input.files) addFiles(Array.from(input.files))
              input.value = ''
            }}/>
          <button type="button" className="icon-button" aria-label="Attach files" disabled={!canAttach}
            onClick={() => picker.current?.click()}><Plus aria-hidden="true"/></button>
          <AgentPicker codename={!!codename} config={config} selected={selected} levels={levels}
            effort={effort} select={select}/>
          <button type="submit" className="icon-button composer-send" aria-label="Send message" aria-describedby={note} disabled={!canSend}
            onMouseDown={event => event.preventDefault()}>
            <ArrowUp aria-hidden="true"/>
          </button>
        </div>
      </form>
      <small id={note} className={hasSkillio && selected !== undefined && !delegated ? 'sr-only' : undefined}>
        {delegated && <span>Delegated access · </span>}
        {selected === undefined ? 'No workspace provider configured.' :
          hasSkillio ? 'Insert /Skillio in each message to run the demo.' : 'This demo requires the Skillio skill.'}
      </small>
      {error && <small role="alert">{error}</small>}
    </div>
  </>
})
