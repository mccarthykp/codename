import { Button } from './design/controls'
import { createRoot } from 'react-dom/client'
import './favicon'
import { modelProviders } from './core/types'
import { authorizationMessage } from './management/modelConnection'
import './styles.css'

const params = new URLSearchParams(location.hash.slice(1))
const provider = params.get('provider')
const state = params.get('state')
const opener = window.opener
const valid = !!opener && !opener.closed && !!state && (provider === 'openai' || provider === 'anthropic')

function finish(approved: boolean) {
  if (!opener.closed) {
    opener.postMessage({type: authorizationMessage, provider, state, approved}, location.origin)
  }
  window.close()
}

createRoot(document.getElementById('root')!).render(
  <main className="profile-picker">
    <section className="settings-card model-authorization">
      <strong>codename · Demo authorization</strong>
      {valid ? <>
        <h1>Authorize {modelProviders[provider]}?</h1>
        <p>Simulate connecting this provider to Demo Workspace. No account is accessed and no data is sent to the provider.</p>
        <div className="mg-actions">
          <Button variant="outline" onClick={() => finish(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => finish(true)}>Authorize</Button>
        </div>
      </> : <>
        <h1>Connect a provider</h1>
        <p>Open Workspace model in Agent settings to start a new demo authorization.</p>
      </>}
    </section>
  </main>
)
