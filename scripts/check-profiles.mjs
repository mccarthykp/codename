// Check production bundles as served, including lazy chunks. Intercept requests
// in memory so these tests cannot touch a provider, server, or the real dist/.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { build } from 'vite'
import { openSettings } from '../tests/settings.ts'
import { selectProfile } from '../config/profiles.ts'

const routes = {
  agent:'agent', procurement:'catalog', finance:'finance', people:'employees',
  orgChart:'org-chart', relay:'relay',
}
// In-memory Vite builds do not copy the public directory.
const mark = readFileSync('apps/web/public/mark.svg')
for (const name of Object.keys(process.env)) if (name.startsWith('VITE_')) delete process.env[name]

async function check(browser, profile, omit) {
  process.env.CODENAME_PROFILE = profile
  process.env.CODENAME_OMIT = omit
  const {features} = selectProfile(profile, omit)
  const result = await build({envDir:false, logLevel:'warn', build:{write:false}})
  const assets = new Map(result.output.map(asset => [asset.fileName, asset]))
  for (const name of ['index.html', 'dashboard.html']) {
    const html = assets.get(name).source
    assert.doesNotMatch(html, /node_modules/)
    const preload = html.match(/href="\.\/([^"]+\.woff2)"/)
    assert.ok(preload && assets.has(preload[1]), 'Missing font preload in ' + name)
  }
  assert.equal([...assets.keys()].some(file => file.endsWith('.jpg')), features.procurement, 'Material photography')
  const js = result.output.filter(asset => asset.type === 'chunk')
  const ids = js.flatMap(chunk => Object.keys(chunk.modules))
  for (const [key, enabled] of Object.entries(features)) {
    const path = key === 'orgChart' ? 'people/OrgChart.tsx' : key + '/'
    assert.equal(ids.some(id => id.includes('/src/modules/' + path)), enabled, 'Check bundle for ' + key)
  }
  const errors = []
  for (const width of [390, 1440]) {
    const page = await browser.newPage({viewport:{width,height:844}, serviceWorkers:'block'})
    try {
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        const asset = assets.get(url.pathname.slice(1))
        if (route.request().method() !== 'GET' || url.origin !== 'https://demo.invalid' ||
          url.search || url.pathname.startsWith('/api/') || (!asset && url.pathname !== '/mark.svg')) {
          errors.push(route.request().method() + ' ' + url.origin + url.pathname)
          return route.abort('blockedbyclient')
        }
        if (!asset) return route.fulfill({contentType:'image/svg+xml',body:mark})
        const contentType = asset.type === 'chunk' ? 'text/javascript' :
          asset.fileName.endsWith('.woff2') ? 'font/woff2' :
          asset.fileName.endsWith('.jpg') ? 'image/jpeg' :
          asset.fileName.endsWith('.css') ? 'text/css' : 'text/html'
        return route.fulfill({contentType,body:asset.type === 'chunk' ? asset.code : Buffer.from(asset.source)})
      })
      await page.routeWebSocket('**/*', socket => {
        errors.push('WebSocket ' + new URL(socket.url()).origin)
        return socket.close()
      })
      await page.addInitScript(() => {
        globalThis.sessionStorage.setItem('forgeworks.session.user.v1', 'admin')
        globalThis.localStorage.setItem('codename.home.admin', 'agent')
      })
      await page.goto('https://demo.invalid/dashboard.html')
      await page.locator('main h1').first().waitFor({state:'attached'})
      assert.equal(await page.getByRole('heading',{name:'Access restricted'}).count(), 0)
      for (const [key, path] of Object.entries(routes)) {
        if (features[key]) continue
        await page.goto('https://demo.invalid/dashboard.html#' + path)
        await page.getByRole('heading',{name:'Access restricted'}).waitFor({timeout:5000})
        assert.equal(await page.locator('a[href="#' + path + '"]').count(), 0)
      }
      await openSettings(page)
      const settings = page.getByRole('navigation', {name:'Settings sections'})
      assert.equal((await settings.innerText()).includes('Workspace model'), features.agent)
      if (!features.agent) assert.doesNotMatch(await settings.innerText(), /Skills|Agent/)
    } finally {
      await page.close()
    }
  }
  assert.deepEqual(errors, [])
  console.log('Verified desktop and mobile bundles', profile, omit)
}

const browser = await chromium.launch()
try {
  await check(browser, 'mvp', '')
  await check(browser, 'full', 'relay,orgChart')
  await check(browser, 'full', 'procurement,finance,people,relay,agent')
} finally {
  await browser.close()
}
