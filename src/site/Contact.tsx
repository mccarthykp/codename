import { Input } from '../design/controls'
import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { canAnimate, play, seconds } from '../shell/motion'
import { SelectControl } from '../shell/SelectControl'
import { useSubmission } from './useSubmission'
import './contact.css'

function ContactForm({close}: {close: () => void}) {
  const {status, submit, resetError} = useSubmission(import.meta.env.VITE_CONTACT_ENDPOINT)
  const [companySize, setCompanySize] = useState('')
  if (status === 'demo' || status === 'sent') return <>
    <p role="status">{status === 'demo' ? 'Demo complete. Your details weren’t sent or saved.' : 'Thanks for reaching out. We’ll be in touch soon.'}</p>
    <button className="action" onClick={close}>Done</button>
  </>

  const pending = status === 'pending'
  return <>
    <p>Tell us a little about yourself and your team.</p>
    <form onSubmit={submit} onChange={resetError}>
      <fieldset disabled={pending}>
        <label>Name<Input name="name" autoComplete="name" placeholder="Your name" required pattern=".*\S.*" maxLength={120}/></label>
        <label>Work email<Input type="email" name="email" autoComplete="email" placeholder="you@company.com" required maxLength={254}/></label>
        <label>Company size
          <SelectControl name="companySize" required value={companySize} onChange={event => setCompanySize(event.target.value)}>
            {!companySize && <option value="" disabled>Select company size</option>}
            {['1–10', '11–50', '51–200', '201–500', '501–1,000'].map(size =>
              <option key={size} value={size}>{size} employees</option>)}
          </SelectControl>
        </label>
        <label>Job title<Input name="jobTitle" autoComplete="organization-title" placeholder="Plant manager" required pattern=".*\S.*" maxLength={120}/></label>
      </fieldset>
      {status === 'failed' && <p role="alert">We couldn’t send your details. Please try again.</p>}
      <button className="action" disabled={pending}>{pending ? 'Sending…' : 'Get in touch'}</button>
    </form>
  </>
}

export default function Contact({onClose}: {onClose: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const stopFade = useRef<() => void>()

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    const initialFocus = matchMedia('(pointer:fine)').matches ? 'input' : 'h2'
    node.querySelector<HTMLElement>(initialFocus)?.focus({preventScroll:true})
    if (canAnimate()) stopFade.current = play(node, {opacity: ['0', '1']}, seconds(node, '--overlay-enter-ms'), 'out')
    return () => stopFade.current?.()
  }, [])

  function close() {
    const node = dialog.current!
    const style = getComputedStyle(node)
    const opacity = style.opacity
    const duration = opacity === '0' ? 0 : seconds(node, '--overlay-exit-ms', style)
    stopFade.current?.()
    stopFade.current = play(node, {opacity: [opacity, '0']}, duration, 'out', () => {
      node.close()
      onClose()
    })
  }

  return <dialog ref={dialog} aria-labelledby="contact-title" onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="contact">
      <div className="brand">codename</div>
      <button className="close" aria-label="Close" onClick={close}><X size={18}/></button>
      <h2 id="contact-title" tabIndex={-1}>Talk to us</h2>
      <ContactForm close={close}/>
    </div>
  </dialog>
}
