import { defineConfig } from '@playwright/test'
import dashboard from './playwright.config'

const url = 'http://127.0.0.1:4194/design-system/'
export default defineConfig({
  ...dashboard,
  testMatch: '**/*.preview.ts',
  outputDir: 'test-results/design-checks',
  use: {...dashboard.use, baseURL: url},
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --outDir ../../test-results/design --host 127.0.0.1 --port 4194 --strictPort',
    url, reuseExistingServer:false,
  },
})
