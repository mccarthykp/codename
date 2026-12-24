import { defineConfig } from '@playwright/test'
import dashboard from './playwright.config'

const baseURL = 'http://127.0.0.1:4298/codename/'

// Compile the hosted client separately. Tests intercept the same-origin model
// endpoints and use synthetic data. No provider credentials or network calls.
export default defineConfig({
  ...dashboard,
  workers:1,
  testMatch:'**/models.hosted.ts',
  outputDir:'test-results/model-checks',
  use:{...dashboard.use, baseURL, serviceWorkers:'block'},
  webServer:{
    command:'node node_modules/vite/bin/vite.js build --outDir ../../test-results/model-build --base /codename/ && ' +
      'node node_modules/vite/bin/vite.js preview --outDir ../../test-results/model-build --host 127.0.0.1 --port 4298 --strictPort --base /codename/',
    env:{VITE_WORKSPACE_MODELS:'server'},
    url:baseURL, reuseExistingServer:false,
  },
})
