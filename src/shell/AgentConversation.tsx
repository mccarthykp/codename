import { Box, FileText } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AgentChat, AgentMessage } from '../core'
import { play, seconds } from './motion'
import { atBottom, MessageStack, mobileChat } from './MessageStack'
import { Thinking } from './Thinking'

// Save the complete turn atomically. Only the latest response has a reveal
// delay, and returning to a chat never restarts the wait.
// Leave time for the dots to settle and three full shimmer passes.
const demoDelay = 4000

export function useThinking(chat?: AgentChat) {
  const last = chat?.messages.at(-1)
  const [shown, setShown] = useState<AgentMessage>()
  const due = last?.role === 'agent' && last.sentAt ? Date.parse(last.sentAt) + demoDelay : 0
  const waiting = last !== shown && due > Date.now()
  useEffect(() => {
    if (!waiting) return
    const timer = window.setTimeout(() => setShown(last), Math.min(demoDelay, due - Date.now()))
    return () => window.clearTimeout(timer)
  }, [last, waiting, due])
  return waiting
}

const chatTime = new Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'})

function timestamp(iso: string) {
  const sent = new Date(iso)
  const date = sent.toDateString() === new Date().toDateString() ? 'Today' : sent.toLocaleDateString()
  return date + ' ' + chatTime.format(sent)
}

const MessageText = memo(function MessageText({message}: {message: AgentMessage}) {
  if (!message.skills?.length) return <>{message.text}</>
  let start = 0
  const pieces = []
  for (const {name, offset} of message.skills) {
    pieces.push(message.text.slice(start, offset))
    pieces.push(<span key={offset} className="chat-skill"><Box size={14} aria-hidden="true"/><span>{name}</span></span>)
    start = offset + name.length
  }
  return <>{pieces}{message.text.slice(start)}</>
})

export const AgentConversation = memo(function AgentConversation({chat, thinking}: {chat: AgentChat; thinking: boolean}) {
  const log = useRef<HTMLElement>(null)
  const count = chat.messages.length
  const previous = useRef(0)
  const first = chat.messages[0]?.sentAt

  useLayoutEffect(() => {
    const node = log.current!
    const entering = !previous.current
    const appended = count > previous.current
    previous.current = count
    if (appended) node.scrollTop = node.scrollHeight
    const duration = seconds(node, '--agent-spread-ms')
    if (entering) return play(node, {opacity:['0', '1']}, duration, 'out')
    const last = node.querySelector('.chat-turns')!.lastElementChild
    if (!last) return
    const reply = play(last as HTMLElement, {opacity:['0', '1']}, duration, 'out')
    const prompt = appended && last.previousElementSibling
      ? play(last.previousElementSibling as HTMLElement, {opacity:['0', '1']}, duration, 'out') : undefined
    return () => { reply(); prompt?.() }
  }, [count, thinking])

  // Keep the newest turn above a growing keyboard or draft, unless the
  // reader has scrolled back. The side pane retains its desktop behavior.
  useLayoutEffect(() => {
    const node = log.current!
    let height = node.clientHeight
    let follow = atBottom(node)
    const scroll = () => {
      if (height === node.clientHeight) follow = atBottom(node)
    }
    const observer = new ResizeObserver(() => {
      height = node.clientHeight
      if (follow && mobileChat.matches && !atBottom(node)) node.scrollTop = node.scrollHeight
    })
    node.addEventListener('scroll', scroll)
    observer.observe(node)
    observer.observe(node.firstElementChild!)
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', scroll)
    }
  }, [])

  return <section className="chat-conversation" ref={log} aria-label={chat.title} role="log" aria-relevant="additions text">
    <MessageStack count={count}>
      <div className="chat-turns">
        {first && <time dateTime={first}>{timestamp(first)}</time>}
        {chat.messages.map((message, index) => <article key={index} data-role={message.role}
          aria-label={message.role === 'user' ? 'You' : 'Agent'}>
          {message.attachments?.map((name, i) => <span key={i} className="sent-file">
            <FileText size={16} aria-hidden="true"/><span>{name}</span>
          </span>)}
          {thinking && index === count - 1 ? <Thinking/> : <MessageText message={message}/>}
        </article>)}
      </div>
    </MessageStack>
  </section>
})
