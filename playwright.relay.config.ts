import {defineConfig} from '@playwright/test'
import {browsers} from './playwright.config'

// relay-local has a single workspace. Share the build, never its mutable store.
export default defineConfig({
  ...browsers,
  workers:2,
  testMatch:'**/relay.live.ts',
  outputDir:'test-results/relay-live',
  globalSetup:'./tests/relayServer.ts',
  use:{...browsers.use,serviceWorkers:'block',trace:{mode:'retain-on-failure',screenshots:false,snapshots:false}},
})
