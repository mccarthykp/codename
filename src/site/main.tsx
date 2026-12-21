import { memo, StrictMode, useEffect, useState, type MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import '../favicon'
import { Check, Mail } from 'lucide-react'
import { enterDemo } from '../demoSession'
import { useSubmission } from './useSubmission'
import { useFocusModality } from '../design/focus'
import { useTheme } from '../shell/useTheme'
import './site.css'

// Keep the idle label in the grid so loading never shifts adjacent controls.
function ButtonLabel({label, pending, busy}: {label: string, pending: boolean, busy: string}) {
  return <span className="button-label">
    <span aria-hidden={pending}>{label}</span>
    <span aria-hidden={!pending}>{busy}</span>
  </span>
}

const TalkToUs = memo(function TalkToUs() {
  const [Contact, setContact] = useState<typeof import('./Contact').default>()
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle')

  async function open(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({preventScroll:true})
    if (status === 'loading') return
    setStatus('loading')
    try {
      const dialog = await import('./Contact')
      setContact(() => dialog.default)
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
  }

  return <>
    <button className="talk" aria-haspopup="dialog" aria-busy={status === 'loading'} onClick={open}>
      <ButtonLabel label="Talk to us" pending={status === 'loading'} busy="Loading…"/>
    </button>
    {status === 'failed' && <span role="alert">Couldn’t load the form. Refresh and try again.</span>}
    {Contact && <Contact onClose={() => setContact(undefined)}/>}
  </>
})

const UpdatesForm = memo(function UpdatesForm() {
  const {status, submit, resetError} = useSubmission(import.meta.env.VITE_UPDATES_ENDPOINT)
  return <form className="updates" onSubmit={submit} aria-label="Product updates">
    {status === 'demo' || status === 'sent' ?
      <div className="confirmation" role="status">
        <Check size={18} aria-hidden="true"/>
        {status === 'demo' ? 'Demo signup complete. Your email was not saved.' : 'Thanks for signing up for product updates.'}
      </div> :
      <div className="email-bar">
        <Mail size={18} aria-hidden="true"/>
        <input type="email" name="email" autoComplete="email" placeholder="Enter your email" aria-label="Email address"
          required maxLength={254} readOnly={status === 'pending'} onChange={resetError}/>
        <button className="action" disabled={status === 'pending'}>
          <ButtonLabel label="Get updates" pending={status === 'pending'} busy="Sending…"/>
        </button>
      </div>}
    {status === 'failed' && <p role="alert">We couldn’t sign you up. Please try again.</p>}
  </form>
})

function Landing({active}: {active: boolean}) {
  return <section className="pitch" hidden={!active}>
    <div className="status"><span/>Pre-alpha</div>
    <h1>Manufacturing orchestration<span>.</span></h1>
    <p>Legacy infrastructure is running your shop.<br/>We're building what comes next.</p>
    <UpdatesForm/>
  </section>
}

function SignIn() {
  const [blocked, setBlocked] = useState(false)
  return <section className="pitch login">
    <h1>Sign in<span>.</span></h1>
    <p>Explore the demo as a workspace admin. No password needed.</p>
    <div className="identity"><span>KM</span>Kevin McCarthy</div>
    <button className="action" onClick={() => {
      try { enterDemo() } catch { setBlocked(true) }
    }}>Log in</button>
    {blocked && <p role="alert">Allow session storage to open the demo.</p>}
  </section>
}

function Site() {
  useTheme()
  useFocusModality()
  const [login, setLogin] = useState(location.hash === '#sign-in')
  useEffect(() => {
    function sync() {
      // Preserve bookmarks from the single-entry demo.
      if (/^#\/?(catalog|orders|suppliers|finance|approvals|guide|agent|inbox|admin)(\/|$)/.test(location.hash)) {
        location.replace('./dashboard.html' + location.hash)
      } else setLogin(location.hash === '#sign-in')
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    document.title = login ? 'Sign in · codename' : 'codename · Manufacturing operations and finance'
  }, [login])

  function goHome(event: MouseEvent<HTMLAnchorElement>) {
    // Keep native new-tab behavior, but never reload the current document.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (!location.hash) return
    history.pushState(null, '', location.pathname + location.search)
    setLogin(false)
  }

  return <div className="site">
    <header>
      <a className="brand" href="./" onClick={goHome}>codename</a>
      <a className="entry" href="#sign-in" aria-hidden={login}>Sign in</a>
      <a className="entry" href="./" onClick={goHome} aria-hidden={!login}>Back</a>
      <TalkToUs/>
    </header>
    <main>
      <Landing active={!login}/>
      {login && <SignIn/>}
    </main>
    <footer>© {new Date().getFullYear()} codename</footer>
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><Site/></StrictMode>)
