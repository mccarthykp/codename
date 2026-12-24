import {defineConfig} from '@playwright/test'
import {randomUUID} from 'node:crypto'
import dashboard from './playwright.config'

// Use the real Go handler with isolated loopback identities. This build never
// replaces the static dashboard and the test data stays out of its assets.
const baseURL = 'http://127.0.0.1:4299/'
export default defineConfig({
  ...dashboard,
  workers:1,
  testMatch:'**/relay.live.ts',
  outputDir:'test-results/relay-live',
  use:{...dashboard.use,baseURL,serviceWorkers:'block'},
  webServer:{
    command:'node node_modules/vite/bin/vite.js build --outDir ../../test-results/relay-build --base /codename/ && ' +
      'go -C apps/api run ./cmd/relay-local -extra-member jordan -assets ../../test-results/relay-build -data ../../test-results/db-' + randomUUID(),
    url:baseURL, reuseExistingServer:false, env:{VITE_RELAY_HOSTED:'true',VITE_RELAY_WORKSPACE:''},
  },
})
