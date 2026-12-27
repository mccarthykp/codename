import { defineConfig } from '@playwright/test'

// Chrome for Testing, Firefox and the Safari engine are installed by Playwright.
// Windows also runs the installed Edge channel. Keep the single-channel override
// for local debugging and machines with a managed browser.
const channel = process.env.DEMO_BROWSER_CHANNEL
if (channel && process.env.CI) throw new Error('DEMO_BROWSER_CHANNEL is for local debugging only. CI must run every supported engine.')
// Raw Chrome touch events and pixel comparisons against Chromium's native
// picker and scrollbars are additional checks on the two Chromium builds.
const chromiumOnly = /@cdp|@chromium-layout/

export const browsers = defineConfig({
  testDir: './tests',
  outputDir: 'test-results/browser',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: true,
  failOnFlakyTests: !!process.env.CI,
  reporter: [[process.env.CI ? 'dot' : 'list'], ['./tests/requireBrowserTests.ts']],
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  projects: channel ? [{name:channel, use:{browserName:'chromium', channel}}] : [
    {name:'chrome', use:{browserName:'chromium', channel:'chromium'}},
    // Isolate Firefox's heavier multi-tab tests from competing context launches.
    {name:'firefox', workers:2, use:{browserName:'firefox'}, grepInvert:chromiumOnly},
    {name:'webkit', use:{browserName:'webkit'}, grepInvert:chromiumOnly},
    ...(process.platform === 'win32' ? [{name:'edge', use:{browserName:'chromium' as const, channel:'msedge'}}] : []),
  ],
  use: {
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 920 },
  },
})

export default defineConfig({
  ...browsers,
  use: {...browsers.use, baseURL: 'http://127.0.0.1:4296/codename/'},
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4296 --strictPort --base /codename/',
    url: 'http://127.0.0.1:4296/codename/',
    reuseExistingServer: false,
  },
})
