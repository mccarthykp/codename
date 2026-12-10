import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: 'workspace.spec.ts',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4296/forgeworks/',
    channel: process.env.DEMO_BROWSER_CHANNEL || undefined,
    viewport: { width: 1440, height: 920 },
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4296 --strictPort --base /forgeworks/',
    url: 'http://127.0.0.1:4296/forgeworks/',
    reuseExistingServer: false,
  },
})
