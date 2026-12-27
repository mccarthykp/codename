// Use the same Vite config and optimizations as the public build. Never bake
// a developer's contact endpoints, workspace, or module selection into CI.
import { build } from 'vite'

for (const name of Object.keys(process.env)) if (/^(VITE_|CODENAME_PROFILE$|CODENAME_OMIT$)/.test(name)) delete process.env[name]
const [mode = 'static', directory] = process.argv.slice(2)
const config = {envDir:false}
switch (mode) {
  case 'static':
    if (process.env.DEMO_BROWSER_CHANNEL) throw new Error('Clear DEMO_BROWSER_CHANNEL to run the full browser matrix')
    break
  case 'design':
    config.mode = 'design'
    config.build = {outDir:'../../test-results/design'}
    break
  case 'models':
    process.env.VITE_WORKSPACE_MODELS = 'server'
    config.base = '/codename/'
    config.build = {outDir:'../../test-results/model-build'}
    break
  case 'relay':
    // Vite clears the output directory. Only accept the fixture's mkdtemp name.
    if (!/^relay-build-[a-zA-Z0-9]{6}$/.test(directory)) throw new Error('Expected a private Relay build directory')
    process.env.VITE_RELAY_HOSTED = 'true'
    config.base = '/codename/'
    config.build = {outDir:'../../test-results/' + directory + '/web'}
    break
  default:
    throw new Error('Unknown test build mode: ' + mode)
}
await build(config)
