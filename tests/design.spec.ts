import { createSeed, STORAGE_KEY } from '../apps/web/src/core'
import { useAgent } from './agentSeed'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { accessibilityIssues } from './accessibility'
import { openSettings } from './settings'

test.use({reducedMotion: 'reduce'})

async function admin(page: Page) {
  await page.addInitScript(() => { sessionStorage['forgeworks.session.user.v1'] ??= 'admin' })
}

test('density follows the user across tabs and reloads without changing the active screen', async ({page, context}) => {
  await admin(page)
  const sibling = await context.newPage()
  await admin(sibling)
  await Promise.all([page.goto('./dashboard.html#finance'), sibling.goto('./dashboard.html#catalog')])
  await openSettings(page)
  const dialog = page.getByRole('dialog', {name:'Settings'})
  await dialog.getByRole('button', {name:'Appearance', exact:true}).click()
  const density = dialog.getByRole('combobox', {name:'Display density'})
  await expect(density).toHaveValue('Standard')
  await expect(density.locator('option')).toHaveText(['Standard','Compact'])
  const panel = await page.locator('.mg-metrics').elementHandle()
  for (const [name,control,card,body] of [
    ['Compact',32,12,14], ['Standard',36,16,14],
  ] as const) {
    await density.selectOption(name)
    await expect(page.locator('html')).toHaveAttribute('data-density',name.toLowerCase())
    await expect(sibling.locator('html')).toHaveAttribute('data-density',name.toLowerCase())
    await expect(sibling.locator('.rail-profile')).toHaveCSS('height', control + 'px')
    await expect(page.locator('.ui-metric').first()).toHaveCSS('padding',card + 'px')
    await expect(page.locator('body')).toHaveCSS('font-size', body + 'px')
    expect(await panel!.evaluate(el => el.isConnected)).toBe(true)
  }
  await density.selectOption('Compact')
  await sibling.close()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-density','compact')
  await page.evaluate(() => {
    localStorage.setItem('codename.density.v1.demo/admin','invalid')
    localStorage.setItem('codename.density.v1.demo/ops','Compact')
  })
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-density','standard')
  await page.evaluate(() => sessionStorage.setItem('forgeworks.session.user.v1','ops'))
  await page.goto('./dashboard.html?user#catalog')
  await expect(page.locator('html')).toHaveAttribute('data-density','compact')
})

test('a retired Floor preference uses Standard before the first sidebar measurement', async ({page}) => {
  await admin(page)
  await page.setViewportSize({width:1024, height:768})
  await page.addInitScript(() => {
    localStorage.setItem('codename.density.v1.demo/admin', 'Floor')
    const firstFrames: number[] = []
    const sample = () => {
      const body = document.querySelector<HTMLElement>('.work-body')
      if (body?.clientWidth) firstFrames.push(body.offsetLeft)
      if (firstFrames.length < 6) requestAnimationFrame(sample)
      else document.documentElement.dataset.frames = firstFrames.join(',')
    }
    requestAnimationFrame(sample)
  })
  await page.goto('./dashboard.html#finance')
  await expect(page.locator('html')).toHaveAttribute('data-density','standard')
  const expected = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-default')))
  await expect(page.locator('html')).toHaveAttribute('data-frames',Array(6).fill(expected).join(','))
})

test('Agent tab aligns with the rail and the selected model scales with text', async ({page}) => {
  await useAgent(page)
  await admin(page)
  await page.setViewportSize({width:900,height:880})
  await page.goto('./dashboard.html#agent')
  await page.getByRole('separator', {name:'Resize sidebar'}).press('Enter')
  const shortcut = page.locator('.rail-modules a[href="#agent"]')
  await expect(shortcut).toBeVisible()
  const model = page.locator('#main-content .composer-model .truncate').first()
  await expect(model).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const width of [900,320]) {
    await page.setViewportSize({width,height:880})
    await expect(page.locator('.mobile-chat-bar')).toHaveCount(width === 320 ? 1 : 0)
    for (const mode of ['standard','compact']) for (const zoom of [100,200]) {
      await page.evaluate(({mode,zoom}) => {
        document.documentElement.dataset.density = mode
        document.documentElement.style.fontSize = zoom + '%'
      }, {mode,zoom})
      // Horizontal truncation is allowed, glyphs must fit their line vertically.
      const label = await model.evaluate(el => ({
        height:el.clientHeight, ink:el.scrollHeight, size:parseFloat(getComputedStyle(el).fontSize),
      }))
      expect(label.height).toBeGreaterThanOrEqual(label.size)
      expect(label.ink - label.height).toBeLessThanOrEqual(1)
      if (width > 760) {
        const title = (await page.locator('.chat-title[aria-pressed=true]').boundingBox())!
        const icon = (await shortcut.boundingBox())!
        expect(Math.abs(title.y + title.height / 2 - icon.y - icon.height / 2)).toBeLessThan(1)
      }
    }
  }
})

test('touch controls remain usable in every density on both sides of the drawer breakpoint', async ({browser, baseURL}) => {
  const page = await browser.newPage({baseURL,hasTouch:true,viewport:{width:390, height:850},reducedMotion:'reduce'})
  try {
    await admin(page)
    await page.goto('./dashboard.html#catalog')
    const query = page.getByLabel('Search materials', {exact:true})
    for (const width of [390,768]) {
      await page.setViewportSize({width,height:850})
      if (width <= 760) await page.getByRole('button',{name:'Open navigation'}).tap()
      await openSettings(page)
      const settings = page.getByRole('dialog',{name:'Settings'})
      await settings.getByRole('button',{name:'Appearance',exact:true}).tap()
      const choice = settings.getByLabel('Display density')
      if (width <= 760) {
        await expect(choice).toHaveCount(0)
        await expect(page.locator('html')).toHaveAttribute('data-density','compact')
      } else {
        for (const name of ['Standard','Compact']) {
          await choice.selectOption(name)
          await expect.poll(async () => (await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44)
        }
      }
      await settings.getByRole('button',{name:'Close settings'}).tap()
      if (width <= 760) await page.locator('.menu-close').tap()
      await query.fill('aluminum')
      await expect(page.locator('.buy-search button')).toHaveCount(0)
      const box = (await query.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      // Tapping where a native search cancel button would sit must keep the query.
      await query.tap({position:{x:box.width - 14, y:box.height / 2}})
      await expect(query).toBeFocused()
      await expect(query).toHaveValue('aluminum')
      await query.clear()
    }
  } finally { await page.close() }
})

test('keyboard focus reveals the complete category at the edge of a narrow strip', async ({page, browserName}) => {
  // macOS WebKit uses Option+Tab to include buttons in keyboard navigation.
  const next = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  await admin(page)
  await page.setViewportSize({width:320, height:780})
  await page.goto('./dashboard.html#catalog')
  const tabs = page.locator('.view-strip button')
  await expect(tabs).toHaveCount(4)
  await page.evaluate(() => document.fonts.ready)
  for (const scale of [100,200]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, scale)
    // Firefox can tab to the scrollport itself before its first control.
    await tabs.first().focus()
    for (const [index, tab] of (await tabs.all()).entries()) {
      if (index) await page.keyboard.press(next)
      await expect(tab).toBeFocused()
      await expect.poll(() => tab.evaluate(button => {
        const {left,right} = button.getBoundingClientRect()
        return left >= 0 && right <= window.innerWidth
      })).toBe(true)
    }
    await expect(tabs.first()).toHaveAttribute('aria-pressed', 'true')
  }
})

test('pages reflow in six widths and retain readable amounts with large text', async ({page}) => {
  await admin(page)
  await page.goto('./dashboard.html#finance')
  const cards = page.locator('.ui-metric')
  await expect(cards).toHaveCount(4)
  await page.evaluate(() => document.fonts.ready)
  const overflow = () => page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(
      '#main-content, .ui-metric, .mg-lenders, .mg-bars, .buy-order-row, .buy-quote, .buy-detail-hero, .mg-split, .ui-detail-grid',
    )).filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))
  for (const width of [320,390,768,1024,1440,1920]) {
    await page.setViewportSize({width,height:880})
    await expect.poll(overflow).toEqual([])
    const counts = await cards.evaluateAll(items => {
      const columns = new Map<number,number>()
      for (const card of items) {
        const y = card.getBoundingClientRect().top
        columns.set(y, (columns.get(y) ?? 0) + 1)
      }
      return Array.from(columns.values())
    })
    expect([[1,1,1,1], [2,2], [4]]).toContainEqual(counts)
  }
  await page.evaluate(() => localStorage.setItem('codename.density.v1.demo/admin','Standard'))
  await page.setViewportSize({width:320, height:800})
  for (const [route,ready] of [['finance','.mg-bars'],['approvals','.ui-detail-grid'],['orders','.buy-order-row'],['catalog/al-plate','.buy-quote']]) {
    await page.goto('./dashboard.html?large#' + route)
    await page.addStyleTag({content:'html { font-size: 200% }'})
    await page.locator(ready).first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    await expect.poll(overflow, {message:route}).toEqual([])
    const wrapped = await page.locator('#main-content .money').evaluateAll(amounts =>
      amounts.filter(el => el.getClientRects().length > 1).map(el => el.textContent))
    expect(wrapped, route).toEqual([])
  }
})

for (const [width, theme] of [[390,'light'],[1440,'dark']] as const) {
  test('automated accessibility scan at ' + width + ' in ' + theme + ' @chromium-layout', async ({page}) => {
    await useAgent(page)
    test.setTimeout(100000)
    await admin(page)
    await page.setViewportSize({width,height:900})
    await page.emulateMedia({colorScheme:theme})
    const violations: string[] = []
    for (const [url,ready] of [
      ['./','.pitch h1'], ['./#sign-in','.login h1'],
      ['./dashboard.html#finance','.ui-metric'],
      ['./dashboard.html#approvals','.mg-approvals'], ['./dashboard.html#catalog','.buy-card'],
      ['./dashboard.html#org-chart','#main-content h1'], ['./dashboard.html#onboarding','#main-content h1'],
      ['./dashboard.html#hiring','#main-content h1'], ['./dashboard.html#time-tracking','#main-content h1'],
      ['./dashboard.html#employees','#main-content h1'],
      ['./dashboard.html#agent','.chat-editor'], ['./dashboard.html#relay/with/ops','.relay-composer'],
    ]) {
      await page.goto(url)
      await page.locator(ready).first().waitFor()
      const issues = await accessibilityIssues(page)
      violations.push(...issues.map(issue => url + ' ' + issue))
    }
    expect(violations).toEqual([])
  })
}

test('public navigation, email form and sign-in reflow with double-size text', async ({page}) => {
  for (const url of ['./', './#sign-in']) {
    await page.goto(url)
    await page.locator('h1:visible').waitFor()
    await page.addStyleTag({content:'html {font-size:200%}'})
    await page.evaluate(() => document.fonts.ready)
    for (const width of [320,390,768,1024,1440,1920]) {
      await page.setViewportSize({width, height:Math.min(1000, width * 2)})
      const overflow = () => page.evaluate(() => {
        const elements = document.querySelectorAll('.site, .site :is(header,nav,h1,button,input,form,p,a,.email-bar,.identity)')
        return Array.from(elements).filter(el => {
          const box = el.getBoundingClientRect()
          return box.width && (el.scrollWidth > el.clientWidth + 2 || box.left < -1 || box.right > innerWidth + 1)
        }).map(el => el.className || el.tagName)
      })
      await expect.poll(overflow, url + ' at ' + width).toEqual([])
    }
  }
})

async function checkSettingsLayout(settings: Locator) {
  const metrics = await settings.locator('.settings-content').evaluate(panel => {
    const style = getComputedStyle(panel)
    const token = (name: string) => parseFloat(style.getPropertyValue('--' + name))
    const row = panel.querySelector('.setting-toggle-row')!
    const title = panel.querySelector('h2')!
    const card = panel.querySelector('.preferences-card')!
    const contentLeft = title.getBoundingClientRect().left + parseFloat(getComputedStyle(title).paddingLeft)
    const inset = innerWidth <= 760 ? token('item-gap') : token('control-inset')
    const box = card.getBoundingClientRect()
    const rowStyle = getComputedStyle(row)
    return {
      actual: {
        // Firefox reports fractional screen coordinates even for an integral CSS inset.
        pageInset: Math.round(box.left - panel.getBoundingClientRect().left),
        sectionGap: Math.round(box.top - title.getBoundingClientRect().bottom),
        titleInset: Math.round(contentLeft - box.left),
        labelOffset: Math.round(Math.abs(row.querySelector('strong')!.getBoundingClientRect().left - contentLeft)),
        rowPadding: [parseFloat(rowStyle.paddingTop), parseFloat(rowStyle.paddingBottom)],
        rowMinimum: parseFloat(rowStyle.minHeight),
      },
      expected: {
        pageInset: token('page-padding-x'),
        sectionGap: token('section-gap'),
        titleInset: token('card-padding') + token('frame-width'),
        labelOffset: 0,
        rowPadding: [inset, inset],
        rowMinimum: token('control-height') + 2 * (inset + token('frame-width')),
      },
    }
  })
  expect(metrics.actual).toEqual(metrics.expected)
}

async function sidebarRow(link: Locator) {
  // The admin’s People links may put Procurement below the fold on tablets.
  await link.scrollIntoViewIfNeeded()
  await expect(link).toBeInViewport({ratio:0.99})
  return link.evaluate(el => {
    const row = el.getBoundingClientRect()
    const icon = el.querySelector('svg')!.getBoundingClientRect()
    const label = el.querySelector('.icon-label')!
    const style = getComputedStyle(el)
    return {
      height:row.height,
      padding:[style.paddingTop,style.paddingRight,style.paddingBottom,style.paddingLeft],
      iconSize:icon.width,
      iconGap:label.getBoundingClientRect().left - icon.right,
      fontSize:getComputedStyle(label).fontSize,
      lineHeight:getComputedStyle(label).lineHeight,
      spaceBelow:el.nextElementSibling!.getBoundingClientRect().top - row.bottom,
    }
  })
}

for (const width of [1440,768,390]) {
  test.describe('Settings navigation at ' + width, () => {
    const hasTouch = width !== 1440
    test.use({hasTouch, viewport:{width,height:720}})

    test('matches workspace sidebar spacing in every density', async ({page,browserName}) => {
      await admin(page)
      await page.goto('./dashboard.html#catalog')
      if (width <= 760) await page.getByRole('button',{name:'Open navigation'}).tap()
      const settings = page.getByRole('dialog',{name:'Settings'})
      const tabs = settings.locator('.settings-nav .nav-link')
      for (const [mode, minimum, next] of [
        ['Standard',36,'Compact'], ['Compact',32,null],
      ] as const) {
        if (width <= 760 && mode === 'Standard') continue
        await expect(page.locator('html')).toHaveAttribute('data-density',mode.toLowerCase())
        await page.evaluate(() => document.fonts.ready)
        const workspace = await sidebarRow(page.locator('.nav-panel [data-nav-path="catalog"]'))
        await openSettings(page)
        const general = await sidebarRow(tabs.first())
        expect(general, mode).toEqual(workspace)
        expect(general.height).toBeGreaterThanOrEqual(hasTouch ? Math.max(44,minimum) : minimum)
        expect(general.spaceBelow).toBeGreaterThanOrEqual(4)
        if (!next) {
          // The last rows must scroll fully into view on keyboard navigation.
          await tabs.nth(-2).focus()
          await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
          await expect(tabs.last()).toBeFocused()
          await expect(tabs.last()).toBeInViewport({ratio:0.99})
          if (width <= 760) {
            await expect(settings.locator('.settings-toolbar')).toBeInViewport({ratio:1})
            await expect(settings.locator('.settings-nav > .overlay-scroll')).toHaveJSProperty('scrollTop',0)
          }
        }
        await settings.getByRole('button',{name:'Appearance',exact:true}).click()
        await checkSettingsLayout(settings)
        if (next) {
          await settings.getByLabel('Display density').selectOption(next)
          await settings.getByRole('button',{name:'Close settings'}).click()
          await expect(settings).toBeHidden()
        }
      }
    })
  })
}

test('settings preserve complete navigation and switch targets with enlarged text', async ({page}) => {
  await admin(page)
  for (const width of [320,768,1024]) {
    await page.setViewportSize({width,height:960})
    await page.goto('./dashboard.html#finance')
    if (width <= 760) await page.getByRole('button',{name:'Open navigation'}).click()
    await openSettings(page)
    const dialog = page.getByRole('dialog', {name:'Settings'})
    await page.addStyleTag({content:'html {font-size:200%}'})
    const overflow = () => dialog.evaluate(node => Array.from(node.querySelectorAll<HTMLElement>(
      '.settings-nav .nav-link,.settings-toolbar button,.session-row,.session-details,.setting-toggle-row',
    )).filter(el => el.clientWidth && (el.scrollWidth - el.clientWidth > 1 ||
      el.getBoundingClientRect().right > innerWidth + 1)).map(el => el.className))
    await expect.poll(overflow).toEqual([])
    await dialog.getByRole('button', {name:'General',exact:true}).click()
    await expect.poll(overflow).toEqual([])
    const toggle = dialog.getByRole('switch',{name:'Automatically convert emoji names'})
    await expect(toggle).toHaveAccessibleDescription(/Relay/)
    if (width <= 760) {
      const target = dialog.locator('.setting-switch-target')
      const rect = await target.boundingBox()
      expect(Math.min(rect!.width,rect!.height)).toBeGreaterThanOrEqual(44)
      const previous = await toggle.isChecked()
      await target.click({position:{x:3,y:3}})
      await expect(toggle).toBeChecked({checked:!previous})
      await dialog.getByRole('button',{name:'Back to Settings',exact:true}).click()
    }
    await dialog.getByRole('button', {name:'Security & access',exact:true}).click()
    await expect(dialog.getByText('Current session')).toBeVisible()
    await expect.poll(overflow).toEqual([])
    await page.goto('about:blank')
  }
})

test('narrow Settings controls reflow at both densities with enlarged text', async ({page}) => {
  await admin(page)
  for (const [width, mode, zoom] of [[320,'compact',200],[320,'standard',200],[768,'standard',200]] as const) {
    await page.setViewportSize({width,height:870})
    await page.goto('./dashboard.html#finance')
    if (width <= 760) {
      const menu = page.locator('.mobile-toggle')
      await expect(menu).toBeVisible()
      if (await menu.getAttribute('aria-expanded') !== 'true') await menu.click()
    }
    await openSettings(page)
    const dialog = page.getByRole('dialog',{name:'Settings'})
    await page.evaluate(({mode,zoom}) => {
      document.documentElement.dataset.density = mode
      document.documentElement.style.fontSize = zoom + '%'
    }, {mode,zoom})
    await page.evaluate(() => document.fonts.ready)
    for (const tab of ['Roles','Branding','Delegate','Workspace model']) {
      await dialog.getByRole('button',{name:tab,exact:true}).click()
      if (tab === 'Workspace model') {
        const power = dialog.getByRole('switch',{name:'AI features'})
        if (!await power.isChecked()) await power.click()
        await dialog.getByRole('button',{name:'OpenAI',exact:true}).click()
      }
      const panel = dialog.locator('.settings-panel')
      const overflow = () => panel.evaluate(node => Array.from(node.querySelectorAll<HTMLElement>(
        '.settings-content,.accent-options label,.mg-role-count,.mg-user-fields label,.provider-key-row,.provider-header,.provider-content,.model-tabs',
      )).filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName))
      await expect.poll(overflow, tab + ' at ' + width).toEqual([])
      if (tab === 'Roles') {
        const gaps = await panel.locator('.mg-person').evaluateAll(rows => rows.map(row =>
          row.querySelector('.mg-role-count .icon-label')!.getBoundingClientRect().top -
          row.querySelector('strong')!.getBoundingClientRect().bottom))
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0)
      }
      if (width <= 760) await dialog.getByRole('button',{name:'Back to Settings',exact:true}).click()
    }
    await page.goto('about:blank')
  }
})

test('slow and unavailable workspace views preserve the shell and modal controls', async ({page}) => {
  await admin(page)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  let release!: () => void
  const waitForSettings = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/SettingsDialog-*.js', async route => {
    await waitForSettings
    await route.abort()
  })
  await page.route('**/assets/Messenger-*.js', route => route.abort())
  await page.goto('./dashboard.html#finance')
  const top = await page.locator('.topbar').elementHandle()
  await page.getByRole('button', {name:/^Settings, currently /}).click()
  await page.getByRole('menuitem', {name:'Settings',exact:true}).click()
  const dialog = page.getByRole('dialog', {name:'Settings'})
  try {
    await expect(dialog.getByRole('status')).toHaveText('Loading settings…')
    expect(await dialog.evaluate(node => node.matches(':modal'))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {
    release()
  }
  await page.getByRole('button', {name:/^Settings, currently /}).click()
  await page.getByRole('menuitem', {name:'Settings',exact:true}).click()
  await expect(dialog.getByRole('alert')).toContainText('load settings')
  await dialog.getByRole('button', {name:'Close settings'}).click()
  await page.locator('a[data-nav-path=relay]').click()
  await expect(page.locator('#main-content').getByRole('alert')).toContainText('load Relay')
  await page.locator('a[data-nav-path=finance]').click()
  await expect(page.locator('.mg-metrics')).toBeVisible()
  expect(await top!.evaluate(n => n.isConnected)).toBe(true)
  expect(errors).toEqual([])
})

test('the quotes panel reserves the same space before and after a material photo loads', async ({page}) => {
  await admin(page)
  let release!: () => void
  const waitForPhoto = new Promise<void>(resolve => { release = resolve })
  await page.route(/\/al-plate(?:-[\w-]+)?\.jpg$/, async route => {
    await waitForPhoto
    await route.continue()
  })
  await page.goto('./dashboard.html#catalog/al-plate', {waitUntil:'domcontentloaded'})
  const panel = page.locator('.buy-panel[aria-labelledby=quotes-title]')
  try {
    await expect(panel).toBeVisible()
    // WebKit can defer fonts.ready until the load event, which the held photo blocks.
    await page.evaluate(async () => {
      await Promise.all(Array.from(document.fonts, face => face.load()))
    })
    const photo = page.locator('.buy-detail-hero img')
    await expect(photo).toHaveJSProperty('complete', false)
    const before = await panel.boundingBox()
    release()
    await photo.evaluate(node => (node as HTMLImageElement).decode())
    const after = await panel.boundingBox()
    expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1)
  } finally {
    release()
  }
})

test('org chart fits neighboring pills at double text size without changing saved positions', async ({page}) => {
  const chart = [
    {userId:'admin', x:0, y:-100},
    {userId:'finance', x:-140, y:100, parentId:'admin'},
    {userId:'ops', x:140, y:100, parentId:'admin'},
  ]
  await admin(page)
  await page.addInitScript(({state, key}) => localStorage.setItem(key, JSON.stringify(state)),
    {state:{...createSeed(), orgChart:chart, accent:'#00B7FF'}, key:STORAGE_KEY})
  await page.setViewportSize({width:1060, height:690})
  await page.goto('./dashboard.html#org-chart')
  const nodes = page.locator('.org-node')
  const fit = page.getByRole('button', {name:'Fit to screen'})
  await expect(nodes).toHaveCount(3)
  for (const size of ['100%', '200%']) {
    await page.locator('html').evaluate((el, size) => { el.style.fontSize = size }, size)
    await fit.click()
    await expect.poll(() => nodes.evaluateAll(items => {
      const [manager, left, right] = items.map(el => el.getBoundingClientRect())
      return manager.bottom < left.top && left.right < right.left
    })).toBe(true)
    for (const node of await nodes.all()) await expect(node).toBeInViewport({ratio:0.99})
  }
  await page.locator('html').evaluate(el => { el.style.fontSize = '' })
  // The center is a square T and the two outer turns stay rounded.
  for (const width of [1060, 390]) {
    await page.setViewportSize({width, height:740})
    const path = page.locator('.org-connections path[data-parent-id="admin"]')
    await expect.poll(() => path.evaluate((el: SVGPathElement) => {
      const hit = (x: number, y: number) => el.isPointInStroke(new DOMPoint(x, y))
      return [hit(0, 0), hit(4, 0), hit(-4, 0), hit(0, -4), hit(-140, 0), hit(140, 0)]
    })).toEqual([true, true, true, true, false, false])
  }
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).orgChart, STORAGE_KEY)).toEqual(chart)
})

test('org chart dots fade toward all four edges in both layouts', async ({page}) => {
  await admin(page)
  await page.goto('./dashboard.html#org-chart')
  const viewport = page.locator('.org-viewport')
  for (const width of [1220, 390]) {
    await page.setViewportSize({width, height:800})
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({colorScheme})
      // Put the dots at known half-cell offsets so we can inspect the gaps too.
      const grid = await viewport.screenshot({style:`
        .org-tools, .org-fit, .org-empty { visibility:hidden }
        .org-viewport { background-position:0 0 !important }
      `})
      const {edge, halfway, inner, corners, center, uniform} = await page.evaluate(async png => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + png
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const contrast = (x: number, y: number) => {
          // A 24px square covers at least one dot at the initial 20px spacing.
          const pixels = ctx.getImageData(x, y, 24, 24).data
          let min = 255, max = 0
          for (let i = 0; i < pixels.length; i += 4) {
            min = Math.min(min, pixels[i])
            max = Math.max(max, pixels[i])
          }
          return max - min
        }
        const {width, height} = canvas
        const x = Math.floor(width / 2), y = Math.floor(height / 3)
        const sides = (dx: number, dy: number) => [
          contrast(dx, y), contrast(width - dx - 24, y),
          contrast(x, dy), contrast(x, height - dy - 24),
        ]
        // Two full strips between dot rows/columns must stay the same color.
        const horizontal = ctx.getImageData(2, 80, width - 4, 1).data
        const vertical = ctx.getImageData(80, 2, 1, height - 4).data
        const mid = (size: number) => Math.round(Math.min(size * .12, 80)) - 12
        return {
          uniform: [horizontal, vertical].every(line => line.every((value, i) => value === horizontal[i % 4])),
          edge: sides(2, 2),
          // Inset a quarter cell horizontally to keep the outermost dots but exclude the rounded pane border.
          corners: [contrast(5, 2), contrast(width - 29, 2),
            contrast(5, height - 26), contrast(width - 29, height - 26)],
          halfway: sides(mid(width), mid(height)),
          inner: sides(Math.floor(width * .28), Math.floor(height * .28)),
          center: contrast(x, y),
        }
      }, grid.toString('base64'))
      expect(uniform).toBe(true)
      expect(center).toBeGreaterThan(0)
      // The outermost dots stay visible even where two fades overlap.
      for (const corner of corners) {
        expect(corner).toBeGreaterThan(center * .28)
        expect(corner).toBeLessThan(center * .57)
      }
      for (const [i, outer] of edge.entries()) {
        expect(outer).toBeGreaterThan(center * .28)
        expect(outer).toBeLessThan(center * .62)
        expect(halfway[i]).toBeGreaterThan(outer)
        expect(halfway[i]).toBeLessThan(center * .9)
        expect(inner[i]).toBeGreaterThanOrEqual(center * .9)
      }
    }
  }
})

test('org chart highlighting changes the border color without adding a ring or width', async ({page}) => {
  await admin(page)
  const state = createSeed()
  state.orgChart = [{userId:'admin', x:0, y:0}, {userId:'ops', x:500, y:0, parentId:'admin'}]
  await page.addInitScript(({state, key}) => localStorage.setItem(key, JSON.stringify(state)),
    {state, key:STORAGE_KEY})
  const person = page.locator('.org-node[data-user-id="ops"]')
  const border = () => person.evaluate(node => {
    const style = getComputedStyle(node)
    return {color:style.borderTopColor, width:style.borderWidth, shadow:style.boxShadow}
  })
  for (const width of [1220, 390]) for (const colorScheme of ['light', 'dark'] as const) {
    await page.setViewportSize({width,height:780})
    await page.emulateMedia({colorScheme})
    await page.goto('./dashboard.html#org-chart')
    await page.mouse.move(0, 0)
    const normal = await border()
    if (width > 760) {
      await person.hover()
      expect(await border()).toMatchObject({width:normal.width, shadow:normal.shadow})
      await person.click()
      await expect(person).toHaveAttribute('aria-pressed', 'true')
    } else {
      const find = page.getByRole('combobox', {name:'Find on chart'})
      await find.fill('Alex')
      await find.press('Enter')
      await expect(person).toHaveAttribute('data-located', 'true')
    }
    const highlighted = await border()
    expect(highlighted).toEqual({...normal, color:colorScheme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'})
    await page.getByRole('button', {name:'Fit to screen'}).click()
    expect(await border()).toEqual(normal)
  }
})
