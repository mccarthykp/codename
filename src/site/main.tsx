import { StrictMode, useEffect, useState, type FormEvent, type MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, ArrowRight, Check, ChevronRight, Mail } from 'lucide-react'
import { enterDemo } from '../demoSession'
import { requestUpdates } from './updates'
import './site.css'

function UpdatesForm() {
  const [status, setStatus] = useState<'idle' | 'pending' | 'demo' | 'sent' | 'failed'>('idle')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'pending') return
    const email = String(new FormData(event.currentTarget).get('email')).trim()
    setStatus('pending')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
      setStatus(await requestUpdates(email, controller.signal))
    } catch {
      setStatus('failed')
    } finally {
      clearTimeout(timeout)
    }
  }

  return <form className="updates" onSubmit={submit} aria-label="Product updates">
    {status === 'demo' || status === 'sent' ?
      <div className="confirmation" role="status">
        <Check size={18} aria-hidden="true"/>
        {status === 'demo' ? 'Demo signup complete. Your email was not saved.' : 'Thanks for signing up for product updates.'}
      </div> :
      <div className="email-bar">
        <Mail size={18} aria-hidden="true"/>
        <input type="email" name="email" autoComplete="email" placeholder="Enter your email" aria-label="Email address"
          required maxLength={254} readOnly={status === 'pending'} onChange={() => setStatus('idle')}/>
        <button className="action" disabled={status === 'pending'}>
          <span className="submit-label">
            <span aria-hidden={status === 'pending'}>Get updates</span>
            {status === 'pending' && <span>Sending…</span>}
          </span>
          <ArrowRight size={17} aria-hidden="true"/>
        </button>
      </div>}
    {status === 'failed' && <p role="alert">We couldn’t sign you up. Please try again.</p>}
  </form>
}

function Landing({active}: {active: boolean}) {
  return <section className="pitch" aria-hidden={!active}>
    <div className="status"><span/>Pre-alpha</div>
    <h1>Manufacturing orchestration<span>.</span></h1>
    <p>Legacy infrastructure is running your shop.<br/>We're building what comes next.</p>
    <UpdatesForm/>
  </section>
}

function SignIn({active}: {active: boolean}) {
  const [blocked, setBlocked] = useState(false)
  return <section className="pitch login" aria-hidden={!active}>
    <h1>Sign in<span>.</span></h1>
    <p>Explore the demo as a workspace admin. No password needed.</p>
    <div className="identity"><span>KM</span>Kevin McCarthy</div>
    <button className="action" onClick={() => {
      try { enterDemo() } catch { setBlocked(true) }
    }}>Log in <ArrowRight size={17} aria-hidden="true"/></button>
    {blocked && <p role="alert">Allow session storage to open the demo.</p>}
  </section>
}

function Site() {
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
      <a className="entry" href="#sign-in" aria-hidden={login}>Demo<ChevronRight size={16} aria-hidden="true"/></a>
      <a className="entry" href="./" onClick={goHome} aria-hidden={!login}><ArrowLeft size={16} aria-hidden="true"/>Back</a>
    </header>
    <main>
      <Landing active={!login}/>
      <SignIn active={login}/>
      <div className="assembly" aria-hidden="true"><img src="./assembly.svg" alt="" fetchPriority="high"/></div>
    </main>
    <footer>© {new Date().getFullYear()} codename</footer>
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><Site/></StrictMode>)
