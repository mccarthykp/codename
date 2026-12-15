import { useRef, useState } from 'react'
import { X } from 'lucide-react'
import { play, seconds } from '../shell/motion'
import { useSubmission } from './useSubmission'

function ContactForm({close}: {close: () => void}) {
  const {status, submit, resetError} = useSubmission(import.meta.env.VITE_CONTACT_ENDPOINT)
  if (status === 'demo' || status === 'sent') return <>
    <p role="status">{status === 'demo' ? 'Demo complete. Your details weren’t sent or saved.' : 'Thanks for reaching out. We’ll be in touch soon.'}</p>
    <button className="action" onClick={close}>Done</button>
  </>

  const pending = status === 'pending'
  return <>
    <p>Tell us a little about yourself and your team.</p>
    <form onSubmit={submit} onChange={resetError}>
      <fieldset disabled={pending}>
        <label>Name<input name="name" autoFocus={matchMedia('(pointer:fine)').matches} autoComplete="name" placeholder="Your name" required pattern=".*\S.*" maxLength={120}/></label>
        <label>Work email<input type="email" name="email" autoComplete="email" placeholder="you@company.com" required maxLength={254}/></label>
        <label>Company size
          <select name="companySize" required defaultValue="">
            <option value="" disabled>Select company size</option>
            {['1–10', '11–50', '51–200', '201–500', '501–1,000', '1,001+'].map(size =>
              <option key={size} value={size}>{size} employees</option>)}
          </select>
        </label>
        <label>Job title<input name="jobTitle" autoComplete="organization-title" placeholder="Plant manager" required pattern=".*\S.*" maxLength={120}/></label>
      </fieldset>
      {status === 'failed' && <p role="alert">We couldn’t send your details. Please try again.</p>}
      <button className="action" disabled={pending}>{pending ? 'Sending…' : 'Get in touch'}</button>
    </form>
  </>
}

export function Contact() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const stopFade = useRef<() => void>()

  function show() {
    const node = dialog.current!
    setOpen(true)
    node.showModal()
    node.scrollTop = 0
    node.querySelector('h2')?.focus({preventScroll:true})
    stopFade.current = play(node, 'opacity', '0', '1', seconds(node, '--overlay-enter-ms'), 'easeOut')
  }

  function close() {
    const node = dialog.current!
    const opacity = getComputedStyle(node).opacity
    stopFade.current?.()
    stopFade.current = play(node, 'opacity', opacity, '0', seconds(node, '--overlay-exit-ms'), 'easeOut', () => {
      node.close()
      setOpen(false)
    })
  }

  return <>
    <button className="talk" aria-haspopup="dialog" onClick={show}>Talk to us</button>
    <dialog ref={dialog} aria-labelledby="contact-title" onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className="contact">
        <div className="brand">codename</div>
        <button className="close" aria-label="Close" onClick={close}><X size={18}/></button>
        <h2 id="contact-title" tabIndex={-1}>Talk to us</h2>
        {open && <ContactForm close={close}/>}
      </div>
    </dialog>
  </>
}
