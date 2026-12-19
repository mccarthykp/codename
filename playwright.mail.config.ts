import { defineConfig } from '@playwright/test'
import dashboard from './playwright.config'

// Exercise the optional mail client only on a separate loopback server.
// The normal dashboard build keeps provider connections disabled.
const baseURL = 'http://127.0.0.1:4298/codename/'
export default defineConfig({
  ...dashboard,
  testMatch: '**/relay.mail.ts',
  outputDir: 'test-results/relay-mail',
  use:{...dashboard.use, baseURL, serviceWorkers:'block'},
  webServer:{
    command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4298 --strictPort --base /codename/',
    url:baseURL, reuseExistingServer:false, env:{VITE_WORKSPACE_MAIL:'true'},
  },
})
