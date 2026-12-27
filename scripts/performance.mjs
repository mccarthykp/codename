// Measure a built site with a fresh browser context per sample. Never contact
// a configured provider or send a message. Timing is diagnostic, not a CI gate.
import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'

const dir = resolve(process.argv[2] ?? 'dist')
const server = await preview({base:'/', build:{outDir:dir}, preview:{host:'127.0.0.1', port:4315, strictPort:true}})
const origin = 'http://127.0.0.1:4315'
const unexpected = []
async function localPage(browser, options) {
  const page = await browser.newPage({...options, serviceWorkers:'block'})
  await page.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && request.method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue()
    unexpected.push(request.method() + ' ' + url.origin + url.pathname)
    return route.abort('blockedbyclient')
  })
  await page.routeWebSocket('**/*', socket => {
    unexpected.push('WebSocket ' + new URL(socket.url()).origin)
    return socket.close()
  })
  return page
}

const pages = [
  ['home', '/', '.pitch h1'],
  ['sign-in', '/#sign-in', '.login h1'],
  ['finance', '/dashboard.html#finance', '.mg-metrics'],
  ['catalog', '/dashboard.html#catalog', '.buy-card'],
  ['approvals', '/dashboard.html#approvals', '.mg-approvals'],
  ['orders', '/dashboard.html#orders', '.buy-orders-grid'],
  ['quotes', '/dashboard.html#catalog/al-plate', '.buy-quote-list'],
  ['suppliers', '/dashboard.html#suppliers', '.directory-card'],
  ['notifications', '/dashboard.html#inbox', '.inbox-tools'],
  ['guide', '/dashboard.html#guide', '.guide-panel'],
  ['relay', '/dashboard.html#relay/with/ops', '.relay-composer textarea'],
  ['agent', '/dashboard.html#agent', '.chat-editor'],
]
// Prepare a demo admin workspace once outside the measured contexts. The Agent
// benchmark needs the workspace switch on, without a live provider or key.
async function agentStorage(browser) {
  const setup = await localPage(browser)
  try {
    await setup.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
    await setup.goto(origin + '/dashboard.html#catalog')
    await setup.getByRole('button',{name:/^Settings, currently /}).click()
    await setup.getByRole('menuitem',{name:'Settings',exact:true}).click()
    await setup.getByRole('button',{name:'Workspace model',exact:true}).click()
    await setup.getByRole('switch',{name:'AI features'}).click()
    await setup.waitForFunction(() => JSON.parse(localStorage.getItem('forgeworks.procurement.v1'))?.workspaceModel?.enabled)
    return await setup.context().storageState()
  } finally { await setup.close() }
}

const sizes = new Map()
function bytes(path) {
  const file = resolve(dir, '.' + path)
  assert(file.startsWith(dir + sep))
  if (!sizes.has(file)) {
    const content = readFileSync(file)
    sizes.set(file, path.endsWith('.woff2') ? content.length : gzipSync(content).length)
  }
  return sizes.get(file)
}
const median = xs => xs.toSorted((a,b) => a-b)[Math.floor(xs.length / 2)]
let browser
try {
  browser = await chromium.launch({channel:'chromium'})
  const enabled = await agentStorage(browser)
  const results = []
  for (const [name,path,ready] of pages) {
    for (const [width,height] of [[1440,900],[390,844]]) {
      const mobile = width < 768
      const samples = []
      for (let run=0;run<3;run++) {
        const page = await localPage(browser, {viewport:{width,height}, hasTouch:mobile, isMobile:mobile,
          storageState:name === 'agent' ? enabled : undefined})
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(() => {
          sessionStorage.setItem('forgeworks.session.user.v1','admin')
          window.perf = {blocking:0, largest:0, shift:0}
          const watch = (type, consume) => new PerformanceObserver(list => {
            for (const entry of list.getEntries()) consume(entry)
          }).observe({type, buffered:true})
          watch('longtask', entry => { window.perf.blocking += Math.max(0,entry.duration-50) })
          watch('largest-contentful-paint', entry => { window.perf.largest = entry.startTime })
          watch('layout-shift', entry => {
            if (!entry.hadRecentInput) window.perf.shift += entry.value
          })
        })
        await page.goto(origin + path)
        await page.locator(ready).first().waitFor({timeout:10000})
        const stats = await page.evaluate(async name => {
          const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
          await document.fonts.ready
          await frame()
          await frame()
          // Keep a comparable 550 ms post-ready measurement window for layout
          // shifts, LCP and long tasks. Readiness was established above.
          const ready = Math.round(performance.now())
          const sampleEnd = performance.now() + 550
          while (performance.now() < sampleEnd) await frame()
          const count = document.getElementsByTagName('*').length
          const vitals = {
            paint:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? NaN),
            largest:Math.round(window.perf.largest) || null,
            shift:Number(window.perf.shift.toFixed(4)), ready,
            files:[...new Set(performance.getEntriesByType('resource').map(entry=>new URL(entry.name).pathname))],
            count, blocking:Math.round(window.perf.blocking),
          }
          // Commit + next paint opportunity. Includes a frame of browser scheduling.
          const times = []
          const header = document.querySelector('.topbar')
          const tabs = document.querySelectorAll('.view-strip button')
          if (name === 'finance' || name === 'catalog') {
            for (let i=0;i<8;i++) {
              const start = performance.now()
              tabs[1-i%2].click()
              await frame()
              await frame()
              times.push(Math.round(performance.now()-start))
              if (document.querySelector('.topbar') !== header) throw Error('Unexpected shell replacement')
            }
          }
          return {...vitals,times}
        }, name)
        const code = stats.files.filter(file => /\.(js|css)$/.test(file))
        const fonts = stats.files.filter(file => file.endsWith('.woff2'))
        const kib = files => Math.ceil(files.reduce((sum,file)=>sum+bytes(file),0)/1024)
        const emoji = stats.files.some(file=>file.includes('EmojiPicker-'))
        const sample = {...stats, gzip:kib(code), fonts:kib(fonts), emoji}
        if (process.argv.includes('--check')) {
          // File budgets are deterministic. Timings depend on the machine.
          const budget = name === 'relay' ? 210 : path.startsWith('/dashboard') ? 190 : 70
          assert(!code.some(file => file.includes('SettingsDialog-')), 'Settings loaded without user intent')
          if (name !== 'relay') assert(!code.some(file => file.includes('Messenger-')), 'Relay loaded on ' + name)
          assert(!emoji, 'Emoji data loaded before opening a picker')
          assert(sample.gzip <= budget, name + ' initial JS and CSS exceed ' + budget + ' KiB gzip')
          const fontBudget = path.startsWith('/dashboard') ? 64 : 32
          assert(sample.fonts <= fontBudget, name + ' initial fonts exceed ' + fontBudget + ' KiB')
        }
        assert.deepEqual(errors, [])
        samples.push(sample)
        await page.close()
      }
      const timings = Object.fromEntries(['paint','largest','shift','ready','blocking','count','gzip','fonts','emoji']
        .map(key=>[key,median(samples.map(s=>s[key]).filter(v=>v !== null && !Number.isNaN(v))) ?? null]))
      results.push({name,width,...timings,tab:median(samples.flatMap(s=>s.times)) ?? null})
    }
  }
  assert.deepEqual(unexpected, [], 'Unexpected requests during performance sampling')
  assert.equal(results.length, pages.length * 2)
  assert.ok(results.length > 0)
  console.log(JSON.stringify({browser:browser.version(), node:process.version, results},null,2))
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
