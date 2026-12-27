import { agentSeed, useAgent } from './agentSeed'
import { accentPalette } from '../apps/web/src/shell/accentPalette'
import { createSeed } from '../apps/web/src/core/seed'
import { workspaceAccents, type HexColor } from '../apps/web/src/core/types'
import { openMemberPermissions, openUserSwitcher, switchUser, openSettings, openUsers, waitForDisclosure } from './settings'
import { checkPillPadding } from './pills'
import { searchHits } from './searchHighlights'
import { seedPromotedSkill } from './skills'
import { selectTheme } from './theme'
import { observeMotion } from './motion'
import { expect, test, type Locator, type Page } from '@playwright/test'

// WebKit on macOS uses Option+Tab to include buttons in keyboard navigation.
function tabToNextControl(browserName: string) {
  return browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
}

// New demos have empty inboxes. Only populate the profiles in tests that exercise notices.
async function seedNotices(page: Page, orders = 1) {
  const state = agentSeed()
  for (let i = 0; i < orders; i++) {
    state.notifications.push({id:'order-' + i, userId:'ops', kind:'order', orderId:'REQ-1041',
      message:'PO-1041 has shipped.', createdAt:'2026-12-08T17:00:00Z', read:i % 2 === 1})
  }
  for (const userId of ['finance', 'admin']) {
    state.notifications.push({id:'review-' + userId, userId, kind:'review', orderId:'REQ-1043',
      message:'REQ-1043 is ready for finance review.', createdAt:'2026-12-09T13:20:00Z', read:false})
  }
  await page.addInitScript(seed => {
    const key = 'forgeworks.procurement.v1'
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(seed))
  }, state)
}

// Read only the dot field. The spinning orb and tab transition have separate layers.
async function agentPixels(control: Locator, region: 'left' | 'right' | 'all' = 'all') {
  return control.locator('.agent-field').evaluate((canvas: HTMLCanvasElement, region) => {
    if (!canvas.width || !canvas.height) return 0
    const width = region === 'all' ? canvas.width : Math.ceil(canvas.width / 3)
    const left = region === 'right' ? canvas.width - width : 0
    const {data} = canvas.getContext('2d')!.getImageData(left, 0, width, canvas.height)
    // Weight opacity by pixel position so moving the same dots changes the result.
    let signature = 0
    for (let i = 3; i < data.length; i += 4) signature += i * data[i]
    return signature
  }, region)
}

test('Agent hover spreads from the pointer and keeps drifting while the pointer rests', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({colorScheme: 'dark', reducedMotion: 'no-preference'})
  await page.clock.install({time: new Date('2026-01-01T12:00:00Z')})
  await page.goto('./dashboard.html#catalog')
  await page.evaluate(() => document.fonts.ready)
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))

  for (const selector of ['.nav-panel [data-nav-path="agent"]', '.agent-button']) {
    const control = page.locator(selector)
    const blob = control.locator('.agent-blob')
    const path = blob.locator('path')
    const label = control.locator('.agent-label')
    await expectAgentOrb(path)
    const initial = await label.boundingBox()
    const {x, y, width, height} = (await control.boundingBox())!
    // Sample the top of the field, clear of the independent icon and label.
    const patch = (left: number, top = 2) => page.screenshot({clip: {x: Math.round(left), y: Math.round(y + top), width: 15, height: 4}})
    const near = () => patch(x + width - 22)
    const below = () => patch(x + width - 22, height - 6)
    const far = () => patch(x + 7)
    const middle = Math.round(x + width / 2)
    const edge = () => page.screenshot({clip: {x: middle - 18, y: y - 6, width: 36, height: 6}})
    const pocket = () => page.screenshot({clip: {x: Math.round(x + width) - 10, y: y + 6, width: 4, height: 4}})
    const beforeNear = await near(), beforeBelow = await below(), beforeFar = await far()
    const outside = await edge(), empty = await pocket()
    await page.mouse.move(x + width - 8, y + 8)
    await page.clock.runFor(16)
    expect(await agentPixels(control)).toBeGreaterThan(0)
    await page.clock.runFor(48)
    await expect.poll(async () => (await near()).equals(beforeNear)).toBe(false)
    // The first burst must not span the full height even in a wide sidebar.
    expect((await below()).equals(beforeBelow)).toBe(true)
    expect((await far()).equals(beforeFar)).toBe(true)
    const start = await path.getAttribute('d')
    await page.clock.runFor(350)
    await expect(control).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(path).toHaveCSS('fill', /^url\(/)
    expect(await path.getAttribute('d')).not.toBe(start)
    await expectAgentOrb(path)
    expect(await path.evaluate(node => node.getBoundingClientRect().width)).toBeLessThan(20)
    expect(await label.boundingBox()).toEqual(initial)
    await expect.poll(async () => (await far()).equals(beforeFar)).toBe(false)
    expect((await below()).equals(beforeBelow)).toBe(false)
    // Sample both ends of the field in the simulated frames, independently of page compositing.
    const ends = () => Promise.all([agentPixels(control, 'right'), agentPixels(control, 'left')])
    const before = await ends()
    await page.clock.runFor(400)
    const after = await ends()
    for (const [i, value] of after.entries()) {
      expect(before[i]).toBeGreaterThan(0)
      expect(value).toBeGreaterThan(0)
      expect(value).not.toBe(before[i])
    }
    expect((await pocket()).equals(empty)).toBe(true)
    expect((await edge()).equals(outside)).toBe(true)
    await page.mouse.move(middle, y + 4)
    await page.clock.runFor(48)
    await expect.poll(async () => (await edge()).equals(outside)).toBe(false)
    await page.clock.runFor(800)
    await expect.poll(async () => (await edge()).equals(outside)).toBe(true)
    await page.mouse.move(500, 400)
    await page.clock.runFor(350)
    await expect.poll(async () => (await near()).equals(beforeNear)).toBe(true)
    await expect.poll(async () => (await far()).equals(beforeFar)).toBe(true)
    await expectAgentOrb(path)
  }
  await page.emulateMedia({reducedMotion: 'reduce'})
  const button = page.locator('.agent-button')
  const box = (await button.boundingBox())!
  const capture = () => page.screenshot({clip: {x: box.x + box.width - 26, y: box.y + 4, width: 20, height: 5}})
  const empty = await capture()
  await page.mouse.move(box.x + 8, box.y + 10)
  await page.clock.runFor(50)
  const path = button.locator('.agent-blob path')
  const shape = await path.getAttribute('d')
  await expect.poll(async () => (await capture()).equals(empty)).toBe(false)
  const still = await capture()
  await page.mouse.move(box.x + box.width - 8, box.y + 10)
  await page.clock.runFor(400)
  expect(await path.getAttribute('d')).toBe(shape)
  expect((await capture()).equals(still)).toBe(true)
  // Resizing clears the bitmap. A restored context must repaint the entire field
  // on the next frame, even without a running clock. Antialiasing can change.
  const field = button.locator('.agent-field')
  const width = await field.evaluate((canvas: HTMLCanvasElement) => {
    const width = canvas.width
    canvas.width = 1
    canvas.dispatchEvent(new Event('contextrestored'))
    return width
  })
  await page.clock.runFor(16)
  await expect(field).toHaveJSProperty('width', width)
  expect(await agentPixels(button, 'left')).toBeGreaterThan(0)
  expect(await agentPixels(button, 'right')).toBeGreaterThan(0)
})

// Read the first semicircle of each dot in the shared SVG path.
async function expectAgentOrb(path: Locator) {
  const d = await path.getAttribute('d')
  const radii = Array.from(d!.matchAll(/M[^a]+a([\d.]+)/g), match => Number(match[1]))
  expect(radii.length).toBeGreaterThan(80)
  expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(2)
}

test('the spinning Agent orb flexes inside a fixed icon throughout a full turn', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.clock.install({time: new Date('2026-01-01T12:00:00Z')})
  await page.goto('./dashboard.html#agent')
  const icon = page.locator('.nav-panel a[href="#agent"] .agent-blob')
  await expect(icon).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  // The icon can be visible before its intersection observer starts the loop.
  // Confirm the path animates before pausing time to sample a complete turn.
  const path = icon.locator('path')
  const first = await path.getAttribute('d')
  await expect.poll(async () => (await path.getAttribute('d')) !== first).toBe(true)
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
  const frame = (await icon.boundingBox())!
  const widths: number[] = []
  for (let elapsed = 0; elapsed < 6000; elapsed += 500) {
    await page.clock.runFor(500)
    const orb = (await path.boundingBox())!
    expect(orb.x).toBeGreaterThanOrEqual(frame.x)
    expect(orb.y).toBeGreaterThanOrEqual(frame.y)
    expect(orb.x + orb.width).toBeLessThanOrEqual(frame.x + frame.width)
    expect(orb.y + orb.height).toBeLessThanOrEqual(frame.y + frame.height)
    expect(Math.max(orb.width, orb.height) / Math.min(orb.width, orb.height)).toBeLessThan(1.15)
    widths.push(orb.width)
  }
  expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(frame.width * .05)
  expect(await icon.boundingBox()).toEqual(frame)
})

// Sample above the icon so the animated foreground never affects the background check.
async function agentBackground(tab: Locator) {
  const {x, y, width} = (await tab.boundingBox())!
  return tab.page().screenshot({clip: {x: x + width / 2 - 6, y: y + 3, width: 12, height: 3}})
}

test('desktop sidebar selects tabs directly and transfers the Agent field across labels and up compact icons', async ({page}) => {
  // The compact icon contains few dots. Fix their random launch order
  // alongside the clock so every run measures the same moving field.
  await page.addInitScript(() => {
    let state = 1
    Math.random = () => {
      state = state * 16807 % 2147483647
      return (state - 1) / 2147483646
    }
  })
  await useAgent(page)
  await page.emulateMedia({reducedMotion: 'no-preference', colorScheme: 'dark'})
  await page.clock.install({time: new Date('2026-01-01T12:00:00Z')})
  await page.goto('./dashboard.html#catalog')
  await page.evaluate(() => document.fonts.ready)
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
  const fill = page.locator('.sidebar-selection')
  const stream = page.locator('.sidebar-stream')
  await expect(fill).toHaveCount(0)
  for (const scope of ['.nav-panel', '.rail-modules']) {
    if (scope === '.rail-modules') {
      await page.locator('.sidebar-resizer').click()
      await expect(page.locator('.workspace')).toHaveClass(/compact/)
      await expect(page.locator('.rail-modules')).toHaveCSS('opacity', '1')
    }
    const tab = (path: string) => page.locator(scope + ' a[href="#' + path + '"]')
    const catalog = tab('catalog'), suppliers = tab('suppliers'), agent = tab('agent')
    const start = (await catalog.boundingBox())!, end = (await suppliers.boundingBox())!
    const {fill: selected, ink: activeInk} = await colors(catalog)
    expect(activeInk).toBe('rgb(255, 255, 255)')
    await suppliers.hover()
    const hover = (await colors(suppliers)).fill
    await suppliers.click()
    await expect(suppliers).toHaveAttribute('aria-current', 'page')
    await expect(suppliers).toHaveCSS('background-color', selected)
    await expect(fill).toHaveCount(0)
    await expect(stream).toHaveCount(0)
    expect(await catalog.boundingBox()).toEqual(start)
    expect(await suppliers.boundingBox()).toEqual(end)
    await catalog.press('Enter')
    await expect(catalog).toHaveAttribute('aria-current', 'page')
    await expect(fill).toHaveCount(0)
    await expect(catalog).toHaveCSS('background-color', selected)

    await agent.press('Enter')
    await expect(agent).toHaveAttribute('aria-current', 'page')
    await page.clock.runFor(90)
    await expect(stream).toHaveCount(0)
    await expect(catalog).not.toHaveAttribute('aria-current')
    await page.clock.runFor(220)
    await expect(fill).toHaveCount(0)
    await expect(page.locator('.agent-button')).toHaveAttribute('aria-expanded', 'false')
    await expect(agent).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

    // Leave near the left edge, then click at the center of another tab.
    const box = (await agent.boundingBox())!
    const x = box.x + box.width * .2
    await page.mouse.move(x, box.y + box.height / 2)
    await page.mouse.move(x, box.y + box.height + 2)
    await catalog.hover()
    await expect(catalog).toHaveCSS('background-color', hover)
    await catalog.click()
    await expect(catalog).toHaveAttribute('aria-current', 'page')
    await expect(catalog).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    // Measure the drawn area inside a tab, excluding the overscan for pointer movement.
    const coverage = (tab: typeof box, left = 0, right = 1) =>
      stream.evaluate((canvas: HTMLCanvasElement, {tab, left, right}) => {
        const bounds = canvas.getBoundingClientRect()
        const sx = canvas.width / bounds.width, sy = canvas.height / bounds.height
        const {data} = canvas.getContext('2d')!.getImageData(
          (tab.x - bounds.x + left * tab.width) * sx, (tab.y - bounds.y) * sy,
          (right - left) * tab.width * sx, tab.height * sy)
        let alpha = 0
        for (let i = 3; i < data.length; i += 4) alpha += data[i]
        return alpha / (255 * data.length / 4)
      }, {tab, left, right})
    const sides = async (tab: typeof box) => scope === '.rail-modules'
      ? [await coverage({...tab, y:tab.y + tab.height * .72, height:tab.height * .28}),
        await coverage({...tab, height:tab.height * .28})]
      : [await coverage(tab, 0, .28), await coverage(tab, .72, 1)]
    await expect(fill).toHaveCount(0)
    await expect(catalog).toHaveCSS('color', activeInk)
    const foreground = scope === '.nav-panel' ? catalog.locator('.icon-label') : catalog.locator('svg')
    const foregroundStyle = () => foreground.evaluate(el => {
      const s = getComputedStyle(el)
      return [s.color, s.fontWeight, s.backgroundImage, s.getPropertyValue('-webkit-text-fill-color'), s.zIndex]
    })
    const initialStyle = await foregroundStyle()
    expect(initialStyle[0]).toBe(activeInk)
    expect(initialStyle[2]).toBe('none')
    expect(Number(initialStyle[4])).toBeGreaterThan(await stream.evaluate(el => Number(getComputedStyle(el).zIndex)))
    // Both ends are present on the first frame, even after a pointer exit on the left.
    const [initialLeft, initialRight] = await sides(box)
    expect(initialLeft).toBeGreaterThan(.06)
    expect(initialRight).toBeGreaterThan(.06)
    // A compact icon has few dots and up to 39ms of random launch stagger.
    // Sample at the last full 16ms frame before the first possible arrival (204ms).
    const departure = 192
    await page.clock.runFor(departure)
    const [leavingLeft, leavingRight] = await sides(box)
    expect(leavingLeft).toBeLessThan(leavingRight * .5)
    await page.clock.runFor(275 - departure)
    const [arrivedLeft, arrivedRight] = await sides(start)
    expect(arrivedLeft).toBeGreaterThan(arrivedRight + .08)
    await expect(catalog).toHaveCSS('color', activeInk)
    // The leading side is already filling while dots are still crossing the gap.
    await page.clock.runFor(90)
    const [filledLeft, filledRight] = await sides(start)
    expect(filledLeft).toBeGreaterThan(.4)
    expect(filledRight).toBeLessThan(.22)
    const gap = {...box, y: box.y + box.height, height: start.y - box.y - box.height}
    expect(await coverage(gap)).toBeGreaterThan(0)
    expect(await foregroundStyle()).toEqual(initialStyle)
    await expect(catalog).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(catalog).toHaveCSS('color', activeInk)
    await page.clock.runFor(225)
    expect(await coverage(box)).toBe(0)
    expect(await coverage(start)).toBeGreaterThan(.7)
    await expect(catalog).toHaveCSS('color', activeInk)
    await page.clock.runFor(70)
    expect(await foregroundStyle()).toEqual(initialStyle)
    await expect(stream).toHaveCount(0)
    await expect(catalog).toHaveCSS('background-color', selected)
  }
  // The empty stream also describes the previous route. Wait for the
  // hash change to select Agent before testing its keyboard exit.
  const agent = page.locator('.rail-modules a[href="#agent"]')
  const catalog = page.locator('.rail-modules a[href="#catalog"]')
  await agent.click()
  await expect(agent).toHaveAttribute('aria-current', 'page')
  await expect(stream).toHaveCount(0)
  await catalog.press('Enter')
  await expect(catalog).toHaveAttribute('aria-current', 'page')
  await expect(stream).toHaveCount(1)
  // A single delayed frame must not jump straight to the solid background.
  await page.clock.fastForward(650)
  await expect(stream).toHaveCount(1)
  await page.emulateMedia({reducedMotion: 'reduce'})
  await expect(stream).toHaveCount(0)
  await expect(fill).toHaveCount(0)
})

test('light sidebar ink stays readable on both sides of the Agent fill', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({colorScheme:'light', reducedMotion:'no-preference'})
  await page.clock.install({time:new Date('2026-01-01T12:00:00Z')})
  await page.goto('./dashboard.html#agent')
  await page.evaluate(() => document.fonts.ready)
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
  for (const scope of ['.nav-panel', '.rail-modules']) {
    const compact = scope === '.rail-modules'
    if (compact) {
      await page.locator('.sidebar-resizer').click()
      await expect(page.locator(scope)).toHaveCSS('opacity', '1')
      await page.locator('html').evaluate(el => el.dataset.workspaceAccent = 'Blue')
      await page.locator(scope + ' a[href="#agent"]').click()
    }
    await page.clock.runFor(360)
    const link = page.locator(scope + ' a[href="#suppliers"]')
    await link.click()
    await expect(link).toHaveAttribute('data-selection-target', 'agent')
    const seen = new Set<string>()
    for (const ms of [0, 190, 100, 30, 40, 40, 70, 75]) {
      await page.clock.runFor(ms)
      const glyphs = await link.locator('svg, .icon-label').evaluateAll(nodes => nodes.map(el => {
        const s = getComputedStyle(el)
        const icon = el.tagName === 'svg'
        return {ink:s.color, backing:icon ? s.filter.match(/rgb\([^)]+\)/)?.[0] : s.webkitTextStrokeColor,
          protected:icon ? s.filter !== 'none' : parseFloat(s.webkitTextStrokeWidth) > 0}
      }))
      expect(glyphs).toHaveLength(compact ? 1 : 2)
      for (const glyph of glyphs) {
        expect(glyph.protected).toBe(true)
        expect(contrast(glyph.ink, glyph.backing!)).toBeGreaterThanOrEqual(4.5)
        seen.add(glyph.ink)
      }
    }
    expect([...seen]).toEqual(['rgb(0, 0, 0)', 'rgb(255, 255, 255)'])
    await page.clock.runFor(140)
    await expect(link).not.toHaveAttribute('data-selection-target')
    await expect(link.locator('svg')).toHaveCSS('filter','none')
    const colorsAfter = await colors(link)
    expect(contrast(colorsAfter.ink, colorsAfter.fill)).toBeGreaterThanOrEqual(4.5)
  }
})

test('desktop Agent orbs keep spinning while the tab and pane backgrounds activate independently', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.clock.install({time: new Date('2026-01-01T12:00:00Z')})
  await page.goto('./dashboard.html#catalog')
  await page.evaluate(() => document.fonts.ready)
  const button = page.locator('.agent-button')
  const tab = page.locator('.nav-panel a[href="#agent"]')
  const buttonIcon = button.locator('.agent-blob path')
  const tabIcon = tab.locator('.agent-blob path')
  // The native visibility observers must start both animations before freezing time.
  await expect(buttonIcon).toBeInViewport()
  await expect(tabIcon).toBeInViewport()
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
  await expectAgentOrb(buttonIcon)
  await expectAgentOrb(tabIcon)
  const initial = await buttonIcon.getAttribute('d')
  await page.clock.runFor(400)
  expect(await buttonIcon.getAttribute('d')).not.toBe(initial)
  expect(await tabIcon.getAttribute('d')).toBe(await buttonIcon.getAttribute('d'))
  const empty = await agentBackground(button)
  await button.click()
  await page.mouse.move(500, 400)
  await page.clock.runFor(700)
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(async () => (await agentBackground(button)).equals(empty)).toBe(false)
  await expectAgentOrb(buttonIcon)
  await expectAgentOrb(tabIcon)
  await tab.press('Enter')
  await expect(tab).toHaveAttribute('aria-current', 'page')
  await page.clock.runFor(700)
  const buttonDots = await agentBackground(button), tabDots = await agentBackground(tab)
  const buttonShape = await buttonIcon.getAttribute('d'), tabShape = await tabIcon.getAttribute('d')
  await page.clock.runFor(700)
  expect(await buttonIcon.getAttribute('d')).not.toBe(buttonShape)
  expect(await tabIcon.getAttribute('d')).not.toBe(tabShape)
  for (const icon of [buttonIcon, tabIcon]) {
    await expectAgentOrb(icon)
  }
  await expect.poll(async () => (await agentBackground(button)).equals(buttonDots)).toBe(false)
  await expect.poll(async () => (await agentBackground(tab)).equals(tabDots)).toBe(false)
  await page.locator('#agent-panel').getByRole('button', {name: 'Close Agent'}).click()
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await page.clock.runFor(500)
  await expect.poll(async () => (await agentBackground(button)).equals(empty)).toBe(true)
  await expectAgentOrb(buttonIcon)
  await expect(tab).toHaveAttribute('aria-current', 'page')
  await expectAgentOrb(tabIcon)
})

test('Agent selection keeps the dots in both sidebar layouts until another tab is selected', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#catalog')
  for (const scope of ['.nav-panel', '.rail-modules']) {
    if (scope === '.rail-modules') await page.locator('.sidebar-resizer').click()
    const tab = page.locator(scope + ' a[href="#agent"]')
    await expect(tab).toBeVisible()
    const icon = tab.locator('.agent-blob path')
    await expectAgentOrb(icon)
    const idleShape = await icon.getAttribute('d')
    const empty = await agentBackground(tab)
    await tab.press('Enter')
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect.poll(async () => (await agentBackground(tab)).equals(empty)).toBe(false)
    expect(await icon.getAttribute('d')).toBe(idleShape)
    await tab.hover()
    await page.mouse.move(500, 400)
    await expect(tab).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    expect((await agentBackground(tab)).equals(empty)).toBe(false)
    expect(await icon.getAttribute('d')).toBe(idleShape)
    await page.locator(scope + ' a[href="#catalog"]').click()
    await expect(tab).not.toHaveAttribute('aria-current', 'page')
    await expect.poll(async () => (await agentBackground(tab)).equals(empty)).toBe(true)
    expect(await icon.getAttribute('d')).toBe(idleShape)
  }
})

test('Agent dots keep moving and clear on deselection after repeated sidebar resizes', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('./dashboard.html#agent')
  const resize = page.locator('.sidebar-resizer')
  const expanded = page.locator('.nav-panel')
  const rail = page.locator('.rail-modules')
  const agent = (nav: Locator) => nav.locator('a[href="#agent"]')
  for (let i = 0; i < 4; i++) {
    // Crossing the drawer breakpoint replaces desktop controls with fresh ones.
    await page.setViewportSize({width:390, height:800})
    await page.locator('.mobile-toggle').click()
    await expect(expanded.locator('.agent-field')).toBeVisible()
    await expanded.locator('a[href="#catalog"]').click()
    await page.setViewportSize({width:1280, height:800})
    await resize.press('Home')
    await agent(rail).click()
    await expect(agent(rail)).toHaveAttribute('aria-current', 'page')
    await expect.poll(() => agentPixels(agent(rail))).toBeGreaterThan(0)
    await resize.press('End')
    await expect.poll(() => agentPixels(agent(expanded))).toBeGreaterThan(0)
    const active = await agentPixels(agent(expanded))
    await expect.poll(() => agentPixels(agent(expanded))).not.toBe(active)
    await expanded.locator('a[href="#orders"]').click()
    await expect.poll(() => agentPixels(agent(expanded))).toBe(0)
    await agent(expanded).click()
  }
})

test.describe('Mobile Agent', () => {
  test.use({hasTouch: true, viewport: {width: 390, height: 800}})

  test('a mouse starts the drawer hover immediately and can resume after cancellation', async ({page}) => {
    await useAgent(page)
    await page.emulateMedia({colorScheme:'light', reducedMotion:'no-preference'})
    await page.clock.install({time:new Date('2026-01-01T12:00:00Z')})
    await page.goto('./dashboard.html#catalog')
    await page.locator('.mobile-toggle').tap()
    const tab = page.locator('.nav-panel a[href="#agent"]')
    await expect(tab).toBeInViewport({ratio:1})
    await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
    // A tab can be fully in the viewport before its drawer stops sliding.
    // Let Playwright verify the pointer target before advancing the first frame.
    await tab.hover()
    await expect(tab.locator('.agent-field')).toBeVisible()
    await page.clock.runFor(16)
    expect(await agentPixels(tab)).toBeGreaterThan(0)
    const {x, y, width, height} = (await tab.boundingBox())!
    await page.clock.runFor(80)
    await tab.dispatchEvent('pointercancel', {pointerType:'mouse'})
    await page.clock.runFor(320)
    expect(await agentPixels(tab)).toBe(0)
    // The pointer never leaves the row, so there is no second pointerenter.
    await page.mouse.move(x + width / 2 + 4, y + height / 2)
    await page.clock.runFor(16)
    expect(await agentPixels(tab)).toBeGreaterThan(0)
    await page.mouse.move(x + width / 2, y + height + 4)
    await page.clock.runFor(320)
    expect(await agentPixels(tab)).toBe(0)
  })

  test('the drawer orb always spins while visible and touch only activates the selected background', async ({page, browserName}) => {
    await useAgent(page)
    await page.emulateMedia({reducedMotion: 'no-preference'})
    await page.goto('./dashboard.html#catalog')
    await page.locator('.mobile-toggle').tap()
    const tab = page.locator('.nav-panel [data-nav-path="agent"]')
    const path = tab.locator('.agent-blob path')
    await expect(path).toHaveAttribute('d', /^M/)
    const start = await path.getAttribute('d')
    await expect(path).toHaveCSS('fill', /^url\(/)
    await expect(tab.locator('.agent-field')).toBeHidden()
    await expect.poll(() => path.getAttribute('d')).not.toBe(start)
    expect(await path.evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(21)

    await expectAgentOrb(path)
    if (browserName === 'chromium') {
      const touch = await page.context().newCDPSession(page)
      const {x, y, width, height} = (await tab.boundingBox())!
      await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:x + width/2, y:y + height/2}]})
      await expectAgentOrb(path)
      await expect(tab.locator('.agent-field')).toBeHidden()
      await touch.send('Input.dispatchTouchEvent', {type:'touchCancel', touchPoints:[]})
      await expectAgentOrb(path)
    }
    const empty = await agentBackground(tab)
    await tab.tap()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('.sidebar-selection, .sidebar-stream')).toHaveCount(0)
    await expect.poll(() => agentPixels(tab)).toBeGreaterThan(0)
    await page.getByRole('button', {name: 'Open navigation'}).tap()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(tab.locator('.agent-field')).toBeVisible()
    await expect(tab).toBeInViewport({ratio:1})
    await expect(tab).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect.poll(async () => (await agentBackground(tab)).equals(empty)).toBe(false)
    await expectAgentOrb(path)
    const dots = await agentBackground(tab), shape = await path.getAttribute('d')
    await expect.poll(() => path.getAttribute('d')).not.toBe(shape)
    await expect.poll(async () => (await agentBackground(tab)).equals(dots)).toBe(false)
    await page.locator('.menu-close').tap()
    await expect(tab).toBeHidden()
    expect(await agentPixels(tab)).toBeGreaterThan(0)
    await page.getByRole('button', {name: 'Open navigation'}).tap()
    await expect(tab).toBeInViewport({ratio:1})
    await expect.poll(async () => (await agentBackground(tab)).equals(dots)).toBe(false)
    await expectAgentOrb(path)
    await page.locator('.nav-panel a[href="#catalog"]').tap()
    await page.getByRole('button', {name: 'Open navigation'}).tap()
    await expect(tab.locator('.agent-field')).toBeHidden()
    await expectAgentOrb(path)
  })
})

test('shared spacing keeps approval labels, nested details and cards visually grouped', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
  await page.goto('./dashboard.html#approvals')
  const card = page.locator('.mg-approvals article').first()
  for (const width of [1440, 375]) {
    await page.setViewportSize({width, height: 800})
    await expect(card).toHaveCSS('padding', width === 375 ? '12px' : '16px')
    await expect(card.locator('.ui-approval-details')).toHaveCSS('padding', '8px')
    await expect(card.locator('.ui-detail-grid')).toHaveCSS('gap', '8px')
    await expect(card.locator('dd').first()).toHaveCSS('margin-top', '4px')
    await expect(card.locator('.mg-row-actions')).toHaveCSS('margin-top', width === 375 ? '20px' : '24px')
    await expect(card.locator('.mg-row-actions button')).toHaveText(['Decline', 'Approve'])
    await expect(card.getByRole('button', {name: 'Approve', exact: true}).locator('.checkmark + .icon-label')).toBeVisible()
  }
  // A denser nested surface must leave its parent and sibling spacing alone.
  await card.evaluate(node => node.style.setProperty('--nested-padding', 'var(--space-1)'))
  await expect(card.locator('.ui-approval-details')).toHaveCSS('padding', '4px')
  await expect(card.locator('.ui-detail-grid')).toHaveCSS('gap', '8px')
  await expect(card).toHaveCSS('padding', '12px')
})

test('purchase order decisions keep the approval icons before their labels through confirmation', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#orders/REQ-1043')
  const order = page.locator('.buy-detail-body .buy-actions')
  const dialog = page.getByRole('dialog')
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({width, height: 800})
    await expect(order.locator('button')).toHaveText(['Decline request', 'Approve request'])
    for (const [name, icon] of [['Decline request', 'svg.lucide-x'], ['Approve request', '.checkmark']]) {
      const action = order.getByRole('button', {name, exact: true})
      await expect(action.locator(icon + ' + .icon-label')).toHaveText(name)
      await action.click()
      const confirm = dialog.getByRole('button', {name, exact: true})
      await expect(confirm.locator(icon + ' + .icon-label')).toHaveText(name)
      await checkControlAlignment(page)
      await dialog.getByRole('button', {name: 'Cancel'}).click()
      await expect(dialog).toBeHidden()
    }
  }
})

test('shared type roles scale with the viewport and respond to theme overrides', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
  await page.goto('./dashboard.html#finance')
  const title = page.locator('.mg-page-title h1')
  const card = page.locator('.mg-section-title h2').first()
  const caption = page.locator('.mg-metric small').first()
  for (const width of [1440, 375]) {
    await page.setViewportSize({width, height: 800})
    await expect(card).toHaveCSS('font-size', width === 375 ? '18px' : '20px')
    await expect(title).toHaveCSS('font-weight', '600')
    await expect(title).toBeVisible()
    const sizes = await Promise.all([title, card, caption].map(el =>
      el.evaluate(node => parseFloat(getComputedStyle(node).fontSize))))
    expect(sizes[0]).toBeGreaterThan(sizes[1])
    expect(sizes[1]).toBeGreaterThan(sizes[2])
  }
  await page.evaluate(() => {
    const theme = document.documentElement.style
    theme.setProperty('--text-title', 'var(--size-24)')
    theme.setProperty('--leading-title', '1.25')
    theme.setProperty('--weight-heading', '700')
  })
  await expect(title).toHaveCSS('font-size', '24px')
  await expect(title).toHaveCSS('line-height', '30px')
  await expect(title).toHaveCSS('font-weight', '700')
  await expect(card).toHaveCSS('font-size', '18px')
  await expect(caption).toHaveCSS('font-size', '12px')
})

const profiles = [
  { id:'ops', name: 'Alex Morgan', finance: false, admin: false, buying: true, lightAvatar: 'rgb(99, 81, 174)' },
  { id:'finance', name: 'Kyle McCarthy', finance: true, admin: false, buying: false, lightAvatar: 'rgb(53, 98, 130)' },
  { id:'admin', name: 'Kevin McCarthy', finance: true, admin: true, buying: true, lightAvatar: 'rgb(98, 98, 103)' },
]
const layouts = [
  { name: 'desktop', width: 1440, height: 920 },
  { name: 'compact sidebar', width: 900, height: 900 },
  { name: 'mobile', width: 320, height: 740 },
]

function luminance(rgb: string) {
  const scale = rgb.startsWith('color(srgb ') ? 1 : 255
  const [r, g, b] = rgb.match(/[\d.]+/g)!.slice(0, 3).map(channel => {
    const value = Number(channel) / scale
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(first: string, second: string) {
  const a = luminance(first), b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

test('shared theme text and essential indicators retain contrast', async ({page}) => {
  await page.goto('./')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({colorScheme})
    const samples: HexColor[] = ['#000000', '#FFFFFF', '#808080', '#0000FF', '#00FFFF', '#FF0000', '#FFFF00', '#00FF00', '#FF00FF']
    for (const accent of [...workspaceAccents, ...samples]) {
      const palette = accent.startsWith('#') ? accentPalette(accent as HexColor) : {}
      await page.locator('html').evaluate((el, {name, palette}) => {
        el.dataset.workspaceAccent = name
        for (const [key, value] of Object.entries(palette)) el.style.setProperty(key, value)
      }, {name:accent, palette})
      // Resolve light-dark() through a real color property in the current scheme.
      const colors = await page.evaluate(() => {
        const probe = document.createElement('span')
        document.body.append(probe)
        const result: Record<string,string> = {}
        const root = getComputedStyle(document.documentElement)
        for (const name of Array.from(root)) {
          if (!name.startsWith('--')) continue
          probe.style.color = `var(${name})`
          result[name.slice(2)] = getComputedStyle(probe).color
        }
        probe.remove()
        return result
      })
      function check(ink: string, surfaces: string[], minimum = 4.5) {
        for (const surface of surfaces) {
          expect(contrast(colors[ink], colors[surface]), `${colorScheme} ${accent} ${ink} on ${surface}`).toBeGreaterThanOrEqual(minimum)
        }
      }
      const panels = ['bg', 'rail-surface', 'surface', 'subtle', 'raised']
      for (const ink of ['ink', 'muted', 'accent']) check(ink, [...panels, 'hover', 'surface-hover', 'accent-area', 'brand-wash'])
      for (const status of ['info', 'danger', 'warning', 'success']) check(status, [`${status}-area`])
      check('nav-ink', ['rail-surface', 'settings-side'])
      check('money-on-chart', ['chart', 'chart-latest'])
      check('money-loss-on-chart', ['chart', 'chart-latest'])
      check('session-dot', ['settings-card'])
      check('accent-amber', ['settings-card'])
      if (accent === 'Amber') expect(colors['accent-amber']).toBe(colors.accent)
      check('brand-blue', ['settings-card'], 3)
      expect(colors.focus).toBe(colors['brand-blue'])
      check('focus', ['dropdown-bg','dropdown-hover-bg','settings-card','hover','surface-hover'], 3)
      for (const ink of ['money', 'money-loss']) check(ink, [...panels, 'surface-hover'])
      check('review-muted', ['review-surface'])
      for (const ink of ['ink', 'accent', 'muted']) check(ink, ['review-surface', 'notification-hover'])
      check('on-action', ['action', 'action-hover', 'action-pressed', 'accent-fill', 'accent-fill-hover'])
      check('on-relay-unread', ['relay-unread'])
      check('ink', ['nav-hover'])
      check('emphasis', ['reaction-selected','dropdown-hover-bg'])
      check('on-inverse', ['inverse', 'inverse-hover'])
      check('on-danger-action', ['danger-action', 'danger-action-hover'])
      check('nav-selected-ink', ['nav-selected'])
      check('dropdown-ink', ['dropdown-bg', 'dropdown-hover-bg'])
      for (const indicator of ['focus', 'indicator', 'notification-dot', 'field-line']) check(indicator, panels, 3)
      // Clear custom overrides just as the workspace does when switching to a preset.
      if (accent.startsWith('#')) await page.locator('html').evaluate((el, keys) => {
        for (const key of keys) el.style.removeProperty(key)
      }, Object.keys(palette))
    }
  }
})

async function colors(element: Locator) {
  return element.evaluate(node => {
    const {color, backgroundColor} = getComputedStyle(node)
    return {ink: color, fill: backgroundColor}
  })
}

async function expectCaretColor(field: Locator, ink: string) {
  await expect.poll(() => field.evaluate(el => el.hasAttribute('data-caret')
    ? getComputedStyle(el.parentElement!, '::after').backgroundColor
    : getComputedStyle(el).caretColor)).toBe(ink)
}

const lightLine = 'rgb(225, 225, 228)'
const lightHover = {fill: 'rgb(227, 227, 230)', ink: 'rgb(18, 18, 19)'}
const controlHover = {
  light: lightHover,
  dark: {fill: 'rgb(50, 50, 53)', ink: 'rgb(255, 255, 255)'},
}
const sidebarHover = {
  light: {...lightHover, fill: 'rgb(214, 214, 217)'},
  dark: {fill: 'rgb(24, 24, 26)', ink: 'rgb(255, 255, 255)'},
}
const darkDropdown = {
  surface: 'rgb(33, 33, 34)',
  border: 'rgb(50, 51, 54)',
  highlight: 'rgb(65, 65, 69)',
  ink: 'rgb(227, 228, 230)',
}

const dropdownHover = {
  light: lightHover,
  dark: {fill: darkDropdown.highlight, ink: darkDropdown.ink},
}

async function checkTooltip(control: Locator, text: string | RegExp, side: 'left' | 'right' | 'auto', theme: 'light' | 'dark') {
  await expect(control).not.toHaveAttribute('title')
  await control.hover()
  const tooltip = control.page().getByRole('tooltip')
  if (control.page().viewportSize()!.width <= 760) {
    await expect(tooltip).toHaveCount(0)
    return
  }
  await expect(tooltip).toHaveText(text)
  await expect(tooltip).toBeInViewport({ratio: 1})
  const label = (await tooltip.boundingBox())!
  const offsets = await tooltip.evaluate(el => {
    const box = el.getBoundingClientRect()
    return Array.from(el.querySelectorAll('span, kbd'), part => {
      const bounds = part.getBoundingClientRect()
      return Math.abs((bounds.top + bounds.bottom - box.top - box.bottom) / 2)
    })
  })
  expect(Math.max(...offsets)).toBeLessThanOrEqual(.5)
  const icon = (await control.boundingBox())!
  if (side === 'auto') {
    expect(label.x >= icon.x + icon.width || label.x + label.width <= icon.x ||
      label.y >= icon.y + icon.height || label.y + label.height <= icon.y).toBe(true)
  } else {
    if (side === 'left') expect(label.x + label.width).toBeLessThan(icon.x)
    else expect(label.x).toBeGreaterThan(icon.x + icon.width)
    if (label.height <= icon.height) expect(label.y + label.height / 2).toBeCloseTo(icon.y + icon.height / 2)
  }
  expect(await colors(tooltip)).toEqual(theme === 'dark'
    ? {fill: darkDropdown.surface, ink: darkDropdown.ink}
    : {fill: 'rgb(255, 255, 255)', ink: 'rgb(18, 18, 19)'})
  await expect(tooltip).toHaveCSS('border-top-color', theme === 'dark' ? darkDropdown.border : lightLine)
  await expect(tooltip).toHaveCSS('border-radius', '6px')
  await expect(tooltip).toHaveCSS('font-size', '12px')
  await expect(tooltip).toHaveCSS('padding', '4px 12px')
  expect(label.height).toBe(32)
  return label
}

async function checkFieldFocus(input: Locator, frame = input) {
  const resting = await frame.evaluate(el => [getComputedStyle(el).borderColor, getComputedStyle(el).boxShadow])
  await input.click()
  await expect(input).toHaveCSS('outline-style', 'none')
  await expect(frame).toHaveCSS('outline-style', 'none')
  await expect(frame).toHaveCSS('border-color', resting[0])
  await expect(frame).toHaveCSS('box-shadow', resting[1])
}

function hasPicker(page: Page) {
  return page.evaluate(() => CSS.supports('appearance','base-select') && CSS.supports('selector(::picker(select))'))
}

async function checkDropdownOptions(select: Locator, theme: 'light' | 'dark') {
  const {fill: highlight, ink} = dropdownHover[theme]
  const page = select.page()
  const triggerFill = theme === 'dark' ? 'rgb(56, 56, 59)' : lightHover.fill
  const frame = await select.evaluate(el => getComputedStyle(el).borderColor)
  const restingFill = (await colors(select)).fill
  await select.hover()
  await expect(select).toHaveCSS('background-color', page.viewportSize()!.width <= 760 ? restingFill : triggerFill)
  await expect(select).toHaveCSS('border-color', frame)
  await expect(select).toHaveCSS('outline-style', 'none')
  expect(contrast((await colors(select)).ink, triggerFill)).toBeGreaterThanOrEqual(4.5)
  const original = await select.inputValue()
  const next = select.locator('option:enabled').nth(1)
  if (!await hasPicker(page)) {
    await select.selectOption(await next.evaluate(option => (option as HTMLOptionElement).value))
    await expect(select.locator('option:checked')).toHaveText((await next.textContent())!)
    await select.selectOption(original)
    return
  }
  const mobile = page.viewportSize()!.width <= 760
  const primary = page.locator(mobile ? 'html' : '.work-body > .primary-scroll')
  const dashboardFilter = await select.evaluate(el => !!el.closest('.primary-scroll'))
  await select.click()
  if (dashboardFilter) {
    await expect(primary).toHaveCSS('overflow-y', mobile ? 'hidden' : 'auto')
    if (mobile) expect(await select.evaluate(el => getComputedStyle(el, '::picker(select)').overscrollBehaviorY)).toBe('none')
  }
  const popup = await select.evaluate(node => {
    const style = getComputedStyle(node, '::picker(select)')
    const field = getComputedStyle(node)
    return {
      surface: style.backgroundColor, border: style.borderTopColor,
      radius: style.borderTopLeftRadius, width: style.borderLeftWidth,
      frame: [field.borderTopColor, field.borderRightColor, field.borderBottomColor],
    }
  })
  expect(popup).toEqual({
    surface: theme === 'dark' ? darkDropdown.surface : 'rgb(255, 255, 255)',
    border: theme === 'dark' ? darkDropdown.border : lightLine,
    radius: '12px', width: '1px',
    frame: Array(3).fill(theme === 'dark' ? 'rgb(83, 83, 89)' : 'rgb(196, 196, 202)'),
  })
  await expect(select).toHaveCSS('color', 'rgba(0, 0, 0, 0)')
  await expect(select.locator('+ svg')).toBeHidden()
  await expect(select.locator('option:checked')).toHaveCount(1)
  if (page.viewportSize()!.width <= 760) await expect(select.locator('option:checked')).toHaveCSS('height', '44px')
  const menuPadding = await select.evaluate(el => getComputedStyle(el, '::picker(select)').padding)
  expect(menuPadding).toBe('4px')
  const marks = await select.locator('option').evaluateAll(options => options.map(option => {
    const row = getComputedStyle(option)
    const check = getComputedStyle(option, '::after')
    const menu = getComputedStyle(option.closest('select')!, '::picker(select)')
    const inset = parseFloat(menu.borderLeftWidth) + parseFloat(menu.paddingLeft)
    const corner = Math.max(0, parseFloat(menu.borderTopLeftRadius) - inset)
    return row.alignItems === 'center' && parseFloat(row.borderTopLeftRadius) === corner &&
      row.textAlign === 'left' && row.justifyContent === 'space-between' &&
      check.maskImage !== 'none' && (check.visibility === 'visible') === option.matches(':checked')
  }))
  expect(marks.every(Boolean)).toBe(true)
  await next.hover()
  await expect(select).toHaveCSS('background-color', triggerFill)
  await expect(select).toHaveCSS('border-color', frame)
  expect(await colors(next)).toEqual({ink, fill: mobile ? popup.surface : highlight})
  expect(contrast(ink, highlight)).toBeGreaterThanOrEqual(4.5)
  await page.keyboard.press('Escape')
  if (dashboardFilter) await expect(primary).toHaveCSS('overflow-y', 'auto')
  await select.press('Space')
  if (dashboardFilter && mobile) await expect(primary).toHaveCSS('overflow-y', 'hidden')
  await page.keyboard.press('ArrowDown')
  await expect(next).toBeFocused()
  expect(await colors(next)).toEqual({ink, fill: highlight})
  await page.keyboard.press('Enter')
  await expect(select).toHaveValue((await next.getAttribute('value'))!)
  expect(await select.evaluate(el => getComputedStyle(el, '::picker(select)').display)).toBe('none')
  if (dashboardFilter) await expect(primary).toHaveCSS('overflow-y', 'auto')
  await select.selectOption(original)
}

async function checkNavigationColors(selected: Locator, other: Locator, surrounding: string, theme: 'light' | 'dark', kind: 'sidebar' | 'pill') {
  const light = theme === 'light'
  const mobile = other.page().viewportSize()!.width <= 760
  const resting = await colors(other)
  if (!light && kind === 'sidebar') expect(resting.ink).toBe('rgb(145, 146, 148)')
  await other.hover()
  const hover = await colors(other)
  expect(hover).toEqual(mobile ? resting : kind === 'pill' ? dropdownHover[theme] : sidebarHover[theme])
  const active = await colors(selected)
  await expect(selected).toHaveCSS('font-weight', await other.evaluate(el => getComputedStyle(el).fontWeight))
  expect(active.ink).toBe('rgb(255, 255, 255)')
  for (const child of await selected.locator('span, svg, b').all()) {
    await expect(child).toHaveCSS('color', active.ink)
  }
  if (!mobile) expect(contrast(hover.ink, hover.fill)).toBeGreaterThanOrEqual(4.5)
  expect(contrast(active.ink, active.fill)).toBeGreaterThanOrEqual(4.5)
  if (light) {
    expect(contrast(active.fill, surrounding)).toBeGreaterThanOrEqual(3)
    if (!mobile) {
      expect(luminance(hover.fill)).toBeLessThan(luminance(surrounding))
      expect(contrast(hover.fill, surrounding)).toBeGreaterThanOrEqual(1.2)
    }
  }
  await selected.hover()
  expect(await colors(selected)).toEqual(active)
  if (kind === 'pill') {
    const inactive = await colors(other)
    expect(inactive).toEqual(light
      ? {fill: 'rgb(255, 255, 255)', ink: 'rgb(18, 18, 19)'}
      : {fill: 'rgb(22, 22, 23)', ink: 'rgb(172, 173, 176)'})
    expect(contrast(inactive.ink, inactive.fill)).toBeGreaterThanOrEqual(4.5)
    expect(inactive.fill === hover.fill).toBe(mobile)
  }
}

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme} bell and sidebar toggle highlight only on hover with a system or saved theme`, async ({page, browserName}) => {
    const opposite = scheme === 'dark' ? 'light' : 'dark'
    await seedNotices(page)
    await page.emulateMedia({colorScheme: scheme})
    await page.goto('./dashboard.html')

    const bell = page.getByRole('button', {name: /^Notifications,/})
    const resting = scheme === 'light' ? 'rgb(82, 82, 87)' : 'rgb(172, 173, 176)'
    const highlighted = scheme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'
    const red = scheme === 'light' ? 'rgb(211, 42, 70)' : 'rgb(255, 104, 127)'

    async function expectBellColors(ink: string) {
      // Only the foreground changes on hover. Wait for it before checking the other colors.
      await expect(bell).toHaveCSS('color', ink)
      await expect(bell).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(bell.locator('i')).toHaveCSS('background-color', red)
    }

    async function checkHover() {
      await expectBellColors(resting)
      await bell.hover()
      await expectBellColors(highlighted)
      await expect(bell.locator('.lucide-bell')).toHaveCSS('stroke', highlighted)
      const backdrop = (await colors(page.locator('.workspace'))).fill
      expect(contrast(highlighted, backdrop)).toBeGreaterThanOrEqual(4.5)
      await page.mouse.move(0, 0)
      await page.getByRole('separator', {name: 'Resize sidebar'}).press(tabToNextControl(browserName))
      await expectBellColors(resting)
      await expect(bell).toBeFocused()
      await expect(bell).toHaveCSS('outline-style', 'solid')
      await expect(page.getByRole('tooltip')).toHaveText('Notifications')
      const focus = await bell.evaluate(el => getComputedStyle(el).outlineColor)
      expect(contrast(focus, backdrop)).toBeGreaterThanOrEqual(3)
      await bell.click()
      await page.getByRole('heading', {name: 'Notifications', exact: true}).hover()
      await expect(bell).toHaveAttribute('aria-expanded', 'true')
      await expectBellColors(resting)
      await bell.hover()
      await expectBellColors(highlighted)
      await expect(bell.locator('.lucide-chevron-up')).toHaveCSS('stroke', highlighted)
      await page.mouse.move(0, 0)
      await expectBellColors(resting)
      await bell.click()
      await expect(page.locator('.inbox-panel')).toBeHidden()
    }

    await checkHover()
    await page.emulateMedia({colorScheme: opposite})
    await selectTheme(page, scheme)
    await page.reload()
    await checkHover()

    await expect(page.locator('.rail-toggle')).toHaveCount(0)
    await expect(page.getByRole('separator', {name: 'Resize sidebar'})).toHaveCSS('cursor', 'col-resize')
  })
}

async function checkTopbarAlignment(page: Page) {
  const strip = page.locator('.view-strip')
  const content = await strip.evaluate(el => {
    const box = el.getBoundingClientRect()
    // When the browser reserves a scrollbar, its track counts towards the right inset.
    const style = getComputedStyle(el)
    const left = parseFloat(style.paddingLeft)
    const right = parseFloat(style.paddingRight)
    return {x: box.x + left, width: box.width - left - right}
  })
  const inset = await strip.evaluate(el => {
    const pane = el.closest('.work-body')!
    return el.getBoundingClientRect().left - pane.getBoundingClientRect().left - pane.clientLeft +
      parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).marginLeft)
  })
  expect(inset).toBeCloseTo(page.viewportSize()!.width <= 760 ? 16 : 24, 1)
  const buttons = page.locator('.topbar').getByRole('button')
  const first = (await buttons.first().boundingBox())!
  if (page.viewportSize()!.width > 760) {
    const breadcrumb = (await page.locator('.breadcrumb').boundingBox())!
    expect(breadcrumb.x).toBeCloseTo((await strip.locator('button span').first().boundingBox())!.x)
    await expect(page.locator('.breadcrumb svg')).toHaveCount(1)
    await expect(page.locator('.breadcrumb > span + .crumb-separator + strong')).toBeVisible()
    await expect(page.locator('.breadcrumb .crumb-separator')).toBeVisible()
  } else {
    expect(Math.abs(first.x - content.x)).toBeLessThanOrEqual(1)
  }
  const bell = (await page.locator('.bell-button').boundingBox())!
  const width = page.viewportSize()!.width
  const logoFrame = (await page.locator(width > 760 ? '.rail-brand' : '.mobile-toggle').boundingBox())!
  expect(bell.y + bell.height / 2).toBeCloseTo(logoFrame.y + logoFrame.height / 2)
  if (width > 760) {
    expect(width - bell.x - bell.width).toBeCloseTo(logoFrame.x)
    expect(bell.y + bell.height).toBeLessThan((await page.locator('.work-body').boundingBox())!.y)
  } else {
    expect(Math.abs(bell.x + bell.width - content.x - content.width)).toBeLessThanOrEqual(1)
  }
}

for (const theme of ['light', 'dark'] as const) {
  test(`finance actions, status labels, and mobile chart values have readable contrast in ${theme} mode`, async ({page}) => {
    await page.emulateMedia({colorScheme: theme === 'dark' ? 'light' : 'dark'})
    await page.goto('./dashboard.html')
    await selectTheme(page, theme)
    await switchUser(page, 'Kyle McCarthy')
    await page.setViewportSize({width: 390, height: 844})
    for (const bar of await page.locator('.mg-bar').all()) {
      const label = await colors(bar.locator('span'))
      expect(contrast(label.ink, (await colors(bar)).fill)).toBeGreaterThanOrEqual(4.5)
    }
    const overdue = await colors(page.getByText('Past due', {exact: true}).first())
    expect(contrast(overdue.ink, overdue.fill)).toBeGreaterThanOrEqual(4.5)

    await page.getByRole('button', {name: 'Review requests'}).click()
    const approve = page.getByRole('button', {name: 'Approve', exact: true}).first()
    const initial = await colors(approve)
    await approve.hover()
    for (const {ink, fill} of [initial, await colors(approve)]) expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('button', {name: 'Decline', exact: true}).first().click()
    await page.getByLabel('Reason for decline').fill('Review the requested quantity.')
    const confirm = page.getByRole('button', {name: 'Confirm decline'})
    await confirm.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
    const resting = await colors(confirm)
    await confirm.hover()
    const hovered = await colors(confirm)
    expect(hovered).toEqual(resting)
    for (const {ink, fill} of [resting, hovered]) expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5)
  })
}

for (const [platform, userId, width] of [['MacIntel','admin',1440],['Win32','finance',900],['Linux x86_64','ops',390],['iPad','ops',390]] as const) {
  test('opt-in shortcuts on ' + platform + ' persist as Mod and run without keyup', async ({page}) => {
    await useAgent(page)
    const mobile = width < 761
    const mac = platform === 'MacIntel' || platform === 'iPad'
    await page.setViewportSize({width:Math.max(width,900),height:844})
    await page.emulateMedia({reducedMotion:'reduce', colorScheme:mac ? 'dark' : 'light'})
    await page.addInitScript(({platform,userId}) => {
      Object.defineProperty(navigator,'platform',{value:platform})
      sessionStorage.setItem('forgeworks.session.user.v1',userId)
    }, {platform,userId})
    await page.goto('./dashboard.html#guide')
    const bell = page.locator('.bell-button')
    await expect(bell).toBeVisible()
    const down = (key:string, primary = true) => page.evaluate(({key,metaKey}) =>
      !document.body.dispatchEvent(new KeyboardEvent('keydown', {
        key,code:'Key'+key.toUpperCase(),metaKey,ctrlKey:!metaKey,bubbles:true,cancelable:true,
      })), {key,metaKey:primary === mac})
    for (const key of ['n','a','s','m']) expect(await down(key)).toBe(false)
    await openSettings(page)
    const settings = page.getByRole('dialog',{name:'Settings'})
    await settings.getByRole('button',{name:'Key bindings'}).click()
    await expect(settings.locator('.binding-controls [aria-pressed=true], .binding-controls [aria-label^="Clear shortcut"]')).toHaveCount(0)
    for (const [action,key] of [['Toggle notifications','n'], ['Toggle Agent pane','a'],
      ['Open settings','s'],['Open messages','m']]) {
      const button = settings.getByRole('button',{name:new RegExp('^'+action+',')})
      await expect(button).toHaveText('Set shortcut')
      await button.click()
      await button.dispatchEvent('keydown',{key,code:'Key'+key.toUpperCase(),metaKey:mac,ctrlKey:!mac})
      await expect(button).toHaveText((mac?'⌘ ':'Ctrl+')+key.toUpperCase())
      await expect(settings.getByLabel('Trigger for '+action)).toBeDisabled()
    }
    const stored = await page.evaluate(id => JSON.parse(localStorage.getItem('codename.bindings.v1.'+id)!),userId)
    expect(stored).toEqual({notifications:'Mod+N',agent:'Mod+A',preferences:'Mod+S',messages:'Mod+M',modes:{}})
    if (mobile) await page.setViewportSize({width,height:844})
    await page.reload()
    await expect(bell).toHaveAttribute('aria-keyshortcuts',mac ? 'Meta+N' : 'Control+N')
    expect(await down('n', false)).toBe(false)
    expect(await down('n')).toBe(true)
    if (mobile) await expect(page).toHaveURL(/#inbox$/)
    else await expect(bell).toHaveAttribute('aria-expanded','true')
    expect(await down('n')).toBe(true)
    if (mobile) await expect(page).toHaveURL(/#guide$/)
    else await expect(bell).toHaveAttribute('aria-expanded','false')
    expect(await down('a')).toBe(true)
    if (mobile) await expect(page).toHaveURL(/#agent$/)
    else await expect(page.locator('.agent-button')).toHaveAttribute('aria-expanded','true')
    expect(await down('m')).toBe(true)
    await expect(page).toHaveURL(/#relay$/)
    expect(await down('s')).toBe(true)
    await expect(settings).toBeVisible()
  })
}

test('global shortcuts leave editing, composition and auto-repeat alone', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('codename.bindings.v1.ops',JSON.stringify({notifications:'J',messages:'/'})))
  await page.goto('./dashboard.html#catalog')
  const bell = page.locator('.bell-button')
  await expect(bell).toHaveAttribute('aria-keyshortcuts','J')
  const prevented = await page.evaluate(() => {
    const intercepted: string[] = []
    function send(target: Element, init: KeyboardEventInit = {}) {
      for (const key of ['j','/']) {
        const event = new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,code:key === 'j' ? 'KeyJ' : 'Slash',...init})
        if (!target.dispatchEvent(event)) intercepted.push(target.tagName+key)
      }
    }
    for (const tag of ['input','textarea','select','div']) {
      const el = document.body.appendChild(document.createElement(tag))
      if (tag === 'div') {
        el.contentEditable = 'true'
        el.innerHTML = '<svg><path/></svg>'
        send(el.querySelector('path')!)
      }
      send(el)
      el.remove()
    }
    send(document.body,{isComposing:true})
    send(document.body,{code:''})
    document.body.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
    send(document.body,{isComposing:false})
    document.body.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))
    send(document.body,{repeat:true})
    return intercepted
  })
  expect(prevented).toEqual([])
  await expect(page).toHaveURL(/#catalog$/)
  await expect(bell).toHaveAttribute('aria-expanded','false')
  await page.keyboard.press('j')
  await expect(bell).toHaveAttribute('aria-expanded','true')
})

test('desktop bindings record, persist and dispatch modifiers in canonical order', async ({page}) => {
  await useAgent(page)
  await page.addInitScript(() => Object.defineProperty(navigator,'platform',{value:'Win32'}))
  await page.setViewportSize({width: 780, height: 700})
  await page.emulateMedia({colorScheme: 'light', reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#catalog')
  const settings = page.getByRole('dialog')
  const editor = (label: string) => settings.getByRole('button', {name: new RegExp('^' + label + ',')})
  await openSettings(page)
  await settings.getByRole('button', {name:'Key bindings'}).click()
  const guide = settings.locator('.chat-bindings')
  await expect(guide.getByRole('heading', {name:'Agent chat'})).toBeVisible()
  await expect(guide.locator('.shortcut-keys')).toHaveText(['Shift + Enter', '/', '↑', '↓', 'Tab', 'Esc'])
  const keys = [
    ['Toggle notifications', 'Shift+n', 'Shift + N'],
    ['Toggle Agent pane', 'Control+b', 'Ctrl+B'],
    ['Toggle sidebar', 'Shift+Control+7', 'Ctrl+Shift+7'],
    ['Open demo guide', 'Shift+Control+k', 'Ctrl+Shift+K'],
    ['Focus search', 'Control+Alt+k', 'Ctrl+Alt+K'],
    ['Open settings', 'Control+Alt+Shift+7', 'Ctrl+Alt+Shift+7'],
  ]
  for (const [label, key, display] of keys) {
    await editor(label).click()
    await page.keyboard.press(key)
    await expect(editor(label)).toHaveText(display)
  }
  const panel = settings.locator('.settings-panel')
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await editor('Toggle Agent pane').click()
  await page.keyboard.press('Control+Shift+7')
  await expect(settings.getByRole('alert')).toContainText('already assigned to Toggle sidebar')
  for (const key of ['Control+Shift+n', 'Control+1', 'Meta+s', 'Meta+Shift+4', 'Control+Meta+q']) {
    await page.keyboard.press(key)
    await expect(settings.getByRole('alert')).toContainText(/reserved/i)
  }
  await page.keyboard.press('Escape')
  await expect(editor('Toggle Agent pane')).toHaveText('Ctrl+B')
  await page.reload()
  const bell = page.locator('.bell-button')
  await expect(bell).toHaveAttribute('aria-keyshortcuts', 'Shift+N')
  await page.getByLabel('Search materials').press('Shift+n')
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await bell.focus()
  await page.keyboard.press('Shift+n')
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Shift+n')
  await page.keyboard.press('Control+b')
  await expect(page.locator('.agent-button')).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Control+Shift+7')
  await expect(page.locator('.sidebar-resizer')).toHaveAttribute('aria-valuenow', '0')
  await checkTooltip(page.locator('.guide-link'), 'Demo guide Press Ctrl+Shift+K', 'right', 'light')
  await page.keyboard.press('Alt+Control+k')
  await expect(page.getByLabel('Search materials')).toBeFocused()
  await bell.focus()
  await page.keyboard.press('Control+Shift+k')
  await expect(page).toHaveURL(/#guide$/)
})

test('ordinary keys and chords share prefixes, show keycaps and respect text input', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({colorScheme: 'dark', reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#catalog')
  await openSettings(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', {name:'Key bindings'}).click()
  const record = (label: string) => dialog.getByRole('button', {name:new RegExp('^' + label + ',')})
  async function chord(first: string, second: string) {
    await page.keyboard.down(first)
    await page.keyboard.press(second)
    await page.keyboard.up(first)
  }
  await record('Toggle Agent pane').click()
  await chord('g', 'n')
  await expect(record('Toggle Agent pane')).toHaveText('G + N')
  await record('Toggle sidebar').click()
  await chord('n', 'g')
  await expect(dialog.getByRole('alert')).toContainText('already assigned to Toggle Agent pane')
  await page.keyboard.press('g')
  await expect(record('Toggle sidebar')).toHaveText('G')
  await record('Toggle notifications').click()
  await page.keyboard.press('/')
  await expect(record('Toggle notifications')).toHaveText('/')
  await record('Open demo guide').click()
  await page.keyboard.press('F2')
  await expect(record('Open demo guide')).toHaveText('F2')
  await page.reload()
  const agent = page.locator('.agent-button')
  const sidebar = page.locator('.sidebar-resizer')
  const bell = page.locator('.bell-button')
  const input = page.getByLabel('Search materials')
  await input.focus()
  await chord('g', 'n')
  await expect(input).toHaveValue('gn')
  await expect(agent).toHaveAttribute('aria-expanded', 'false')
  await input.clear()
  await agent.focus()
  await agent.hover()
  const tip = page.getByRole('tooltip')
  await expect(tip).toHaveText('New chat Press G + N')
  await expect(tip.locator('kbd')).toHaveText(['Press G', 'N'])
  await expect(tip.locator('kbd').first()).toHaveCSS('border-top-width', '1px')
  expect((await colors(tip.locator('.shortcut-keys'))).ink).not.toBe((await colors(tip)).ink)
  const box = (await tip.boundingBox())!
  expect(box.x + box.width).toBeLessThan((await agent.boundingBox())!.x)
  await chord('n', 'g')
  await expect(agent).toHaveAttribute('aria-expanded', 'true')
  await expect(sidebar).toHaveAttribute('aria-valuenow', '67')
  await chord('g', 'n')
  await expect(agent).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('g')
  await expect(sidebar).toHaveAttribute('aria-valuenow', '0')
  await page.keyboard.press('/')
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('F2')
  await expect(page).toHaveURL(/#guide$/)
})

test('desktop shortcuts remember press, release and one-shot hold triggers', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({reducedMotion:'reduce', colorScheme:'dark'})
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
  await page.goto('./dashboard.html#catalog')
  const dialog = page.getByRole('dialog')
  const trigger = (name: string) => dialog.getByRole('combobox', {name:'Trigger for ' + name})
  const editor = (name: string) => dialog.getByRole('button', {name:new RegExp('^' + name + ',')})
  await openSettings(page)
  await dialog.getByRole('button', {name:'Key bindings'}).click()
  await expect(dialog.locator('#shortcut-help')).toHaveText('Create your own keyboard shortcuts. Your system or browser may intercept reserved shortcuts.')
  const bellKeys = editor('Toggle notifications')
  await expect(bellKeys).toHaveText('Set shortcut')
  await bellKeys.click()
  await page.keyboard.press('Alt+n')
  await expect(bellKeys.locator('kbd')).toHaveText(['Alt', 'N'])
  await expect(trigger('Toggle notifications')).toHaveValue('Press')
  await trigger('Toggle notifications').selectOption('Release')
  await editor('Toggle Agent pane').click()
  await page.keyboard.down('g')
  await page.keyboard.press('n')
  await page.keyboard.up('g')
  await trigger('Toggle Agent pane').selectOption('Hold')
  await editor('Toggle sidebar').click()
  await page.keyboard.press('s')
  await expect(trigger('Toggle sidebar')).toHaveValue('Press')
  const keyStyle = (key: Locator) => key.evaluate(node => {
    const style = getComputedStyle(node)
    return [style.font, style.color, style.border, style.borderRadius, style.padding, style.height]
  })
  const savedStyle = await keyStyle(bellKeys.locator('kbd').first())
  await page.reload()
  const bell = page.locator('.bell-button')
  const agent = page.locator('.agent-button')
  const sidebar = page.locator('.sidebar-resizer')
  await checkTooltip(agent, 'New chat Hold G + N', 'left', 'dark')
  await expect(page.getByRole('tooltip').locator('kbd')).toHaveText(['Hold G', 'N'])
  await checkTooltip(bell, 'Notifications Release Alt + N', 'left', 'dark')
  await expect(page.getByRole('tooltip').locator('kbd')).toHaveText(['Release Alt', 'N'])
  expect(await keyStyle(page.getByRole('tooltip').locator('kbd').first())).toEqual(savedStyle)
  await openSettings(page)
  await dialog.getByRole('button', {name:'Key bindings'}).click()
  await expect(trigger('Toggle notifications')).toHaveValue('Release')
  await expect(trigger('Toggle Agent pane')).toHaveValue('Hold')
  await dialog.getByRole('button', {name:'Close settings'}).click()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.down('s')
  await expect(sidebar).toHaveAttribute('aria-valuenow', '0')
  await page.keyboard.up('s')
  await page.keyboard.down('Alt')
  await page.keyboard.down('n')
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.up('n')
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.up('Alt')
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await bell.click()
  await page.clock.install({time:new Date('2026-12-14T15:00:00Z')})
  await page.clock.pauseAt(new Date('2026-12-14T15:00:01Z'))
  await page.keyboard.down('g')
  await page.keyboard.down('n')
  await page.clock.fastForward(399)
  await expect(agent).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.up('g')
  await page.keyboard.up('n')
  await page.clock.fastForward(500)
  await expect(agent).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.down('n')
  await page.keyboard.down('g')
  await page.clock.fastForward(399)
  await expect(agent).toHaveAttribute('aria-expanded', 'false')
  await page.clock.fastForward(1)
  await expect(agent).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.down('g')
  await page.clock.fastForward(1200)
  await page.keyboard.up('g')
  await page.keyboard.up('n')
  await expect(agent).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.down('g')
  await page.keyboard.down('n')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.clock.fastForward(500)
  await page.keyboard.up('g')
  await page.keyboard.up('n')
  await expect(agent).toHaveAttribute('aria-expanded', 'true')
})

test('desktop shortcuts sync across tabs and only run on a focused dashboard', async ({page, context}) => {
  await page.emulateMedia({colorScheme:'light', reducedMotion:'reduce'})
  await page.setViewportSize({width: 780, height: 680})
  await page.goto('./dashboard.html#orders')
  const other = await context.newPage()
  await other.goto('./dashboard.html#catalog')
  await page.bringToFront()
  await openSettings(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', {name:'Key bindings'}).click()
  const toggle = dialog.getByRole('button', {name:/^Toggle notifications,/})
  await toggle.press('Enter')
  await page.keyboard.press('Alt+j')
  await expect(toggle).toHaveText('Alt + J')
  await expect(other.locator('.bell-button')).toHaveAttribute('aria-keyshortcuts', 'Alt+J')
  await checkControlAlignment(page)
  await page.keyboard.press('Escape')
  const bell = page.locator('.bell-button')
  await expect(dialog).toHaveCount(0)
  await page.evaluate(() => {
    const dispatch = (init: KeyboardEventInit) => document.body.dispatchEvent(new KeyboardEvent('keydown',
      {bubbles:true, key:'j', altKey:true, ...init}))
    dispatch({repeat:true})
    dispatch({isComposing:true})
    Object.defineProperty(document, 'hasFocus', {configurable:true, value:() => false})
    dispatch({})
    Reflect.deleteProperty(document, 'hasFocus')
  })
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Alt+j')
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await other.close()
})

test('desktop key bindings respect profiles, conflicts, inactive controls and the mobile breakpoint', async ({page, browserName}) => {
  await useAgent(page)
  await page.emulateMedia({colorScheme: 'dark', reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#catalog')
  const bell = page.locator('.bell-button')
  const settings = page.getByRole('dialog', {name: 'Settings'})
  const tab = (name: string) => settings.getByRole('button', {name, exact: true})
  const record = (label: string) => settings.getByRole('button', {name: new RegExp('^' + label + ',')})
  const press = (key: string) => page.keyboard.press('Alt+' + key)
  await expect(bell).not.toHaveAttribute('aria-keyshortcuts')
  await switchUser(page, 'Kevin McCarthy')
  await expect(bell).not.toHaveAttribute('aria-keyshortcuts')
  await openSettings(page)
  await tab('Key bindings').click()
  await record('Toggle notifications').click()
  await press('n')
  await tab('Close settings').click()
  await expect(bell).toHaveAttribute('aria-keyshortcuts', 'Alt+N')
  await press('n')
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await checkTooltip(bell, 'Close notifications Press Alt + N', 'left', 'dark')
  await press('n')
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await page.getByLabel('Search materials').focus()
  await press('n')
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await openSettings(page)
  await tab('Key bindings').click()
  await press('n')
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  const agent = record('Toggle Agent pane')
  await agent.click()
  await press('n')
  await expect(settings.getByRole('alert')).toContainText('already assigned to Toggle notifications')
  for (const key of ['Meta+q', 'Control+w', 'Alt+d', 'Alt+ArrowUp', 'F5']) {
    await page.keyboard.press(key)
    await expect(settings.getByRole('alert')).toContainText(/reserved|unsupported/i)
  }
  await page.keyboard.press('Escape')
  await expect(agent).toHaveText('Set shortcut')
  await expect(settings.getByRole('alert')).toHaveCount(0)
  for (const [label, key] of [['Toggle Agent pane', 'k'], ['Toggle sidebar', 's'], ['Open settings', 'p'],
    ['Open demo guide', 'g'], ['Focus search', 'm'], ['Toggle Preferred only', 'l'],
    ['Toggle unread only', 'u'], ['Sort notifications', 'o'], ['Filter notifications', 'i']]) {
    await record(label).click()
    await press(key)
    await expect(record(label)).toHaveText('Alt + ' + key.toUpperCase())
  }
  await tab('Close settings').click()
  await page.reload()
  await expect(bell).toHaveAttribute('aria-keyshortcuts', 'Alt+N')
  await press('k')
  await expect(page.locator('.agent-button')).toHaveAttribute('aria-expanded', 'true')
  await press('k')
  await press('s')
  await expect(page.locator('.sidebar-resizer')).toHaveAttribute('aria-keyshortcuts', 'Alt+S')
  await expect(page.locator('.sidebar-resizer')).toHaveAttribute('aria-valuenow', '0')
  await press('m')
  await expect(page.getByLabel('Search materials')).toBeFocused()
  await bell.focus()
  await press('n')
  const unread = page.getByRole('button', {name:'Unread only'})
  await expect(unread).toBeVisible()
  await expect(page.locator('.workspace :focus')).toHaveCount(0)
  await checkTooltip(unread, 'Unread only Press Alt + U', 'left', 'dark')
  await press('u')
  await expect(page.locator('.workspace :focus')).toHaveCount(0)
  await expect(unread).toHaveAttribute('aria-pressed', 'true')
  // Native menus are outside the DOM on some engines. Also verify which picker the shortcut requests.
  await page.locator('.inbox-tools select').evaluateAll(controls => {
    for (const el of controls as HTMLSelectElement[]) {
      const show = el.showPicker?.bind(el)
      el.showPicker = () => { el.dataset.requested = 'true'; show?.() }
    }
  })
  for (const [key, label] of [['o','Sort notifications'], ['i','Filter notifications']]) {
    await bell.focus()
    await press(key)
    await expect(page.getByLabel(label, {exact:true})).toHaveAttribute('data-requested', 'true')
    const popup = page.locator('.inbox-tools select:open')
    if (browserName === 'chromium') await expect(popup).toHaveAttribute('aria-label', label)
    if (await popup.count()) await page.keyboard.press('Escape')
  }
  await bell.focus()
  await press('n')
  await press('g')
  await expect(page).toHaveURL(/#guide$/)
  await page.goto('./dashboard.html#suppliers')
  const filter = page.getByLabel('Preferred only')
  await expect(filter).toBeVisible()
  await press('l')
  await expect(filter).toBeChecked()
  await press('l')
  await expect(filter).not.toBeChecked()
  await press('p')
  await tab('Key bindings').click()
  await tab('Clear shortcut for Toggle notifications').click()
  await expect(record('Toggle notifications')).toHaveText('Set shortcut')
  await page.reload()
  await expect(bell).toBeVisible()
  await expect(bell).not.toHaveAttribute('aria-keyshortcuts')
  await press('p')
  await tab('Key bindings').click()
  await record('Toggle notifications').click()
  await press('Shift+k')
  await tab('Close settings').click()
  await expect(bell).toHaveAttribute('aria-keyshortcuts', 'Alt+Shift+K')
  await page.setViewportSize({width:390,height:800})
  // The shortcut is identical on both layouts. Wait for the bell to switch
  // from controlling a desktop panel to navigating between mobile pages.
  await expect(page.getByRole('button', {name: /^Open navigation for /})).toBeVisible()
  await expect(bell).not.toHaveAttribute('aria-controls')
  await expect(bell).toHaveAttribute('aria-keyshortcuts', 'Alt+Shift+K')
  await press('Shift+k')
  await expect(page).toHaveURL(/#inbox$/)
  await expect(bell).toHaveAttribute('aria-current', 'page')
  await press('Shift+k')
  await expect(page).toHaveURL(/#suppliers$/)
  await expect(bell).not.toHaveAttribute('aria-current')
  await page.setViewportSize({width:1280,height:900})
  await expect(bell).toHaveAttribute('aria-controls', 'notification-panel')
  await expect(bell).toHaveAttribute('aria-keyshortcuts', 'Alt+Shift+K')
  await switchUser(page, 'Alex Morgan')
  await expect(bell).not.toHaveAttribute('aria-keyshortcuts')
  await press('k')
  await expect(page.locator('.agent-button')).toHaveAttribute('aria-expanded', 'false')
})

test('settings update the current profile and share theme and permissions with the dashboard', async ({page}) => {
  await page.emulateMedia({colorScheme: 'dark', reducedMotion: 'reduce'})
  await page.goto('./dashboard.html')
  const account = page.locator('.rail-profile')
  const dialog = page.getByRole('dialog', {name: 'Settings'})
  const tab = (name: string) => dialog.getByRole('button', {name, exact: true})
  await openSettings(page)
  await expect(dialog.getByRole('heading', {name: 'General'})).toBeVisible()
  const home = dialog.getByLabel('Default home view')
  await expect(home.locator('option[value="admin"]')).toHaveCount(0)
  await checkDropdownOptions(home, 'dark')
  await home.selectOption('orders')
  const selected = home.locator('option:checked')
  await expect(selected).toHaveText('Purchase orders')
  if (await hasPicker(page)) {
    await home.click()
    const field = (await home.boundingBox())!
    const row = (await selected.boundingBox())!
    expect(Math.abs(row.y + row.height / 2 - field.y - field.height / 2)).toBeLessThan(1)
    await page.keyboard.press('Escape')
  }
  await expect(dialog.getByText('Compact sidebar')).toHaveCount(0)
  await tab('Appearance').click()
  await dialog.getByLabel('Theme').selectOption('light')
  await tab('Profile').click()
  await expect(dialog.getByText('Alex Morgan')).toBeVisible()
  await tab('Close settings').click()
  await expect(account).toBeFocused()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('separator', {name: 'Resize sidebar'}).press('Enter')
  await expect(page.getByRole('separator', {name: 'Resize sidebar'})).toHaveAttribute('aria-valuenow', '0')
  await page.reload()
  await expect(page.getByRole('heading', {name: 'Purchase orders', exact: true})).toBeVisible()
  await switchUser(page, 'Kevin McCarthy')
  await openSettings(page)
  await expect(home).toHaveValue('')
  await expect(home.locator('option[value="admin"]')).toHaveCount(0)
  await tab('Users').click()
  await tab('Edit permissions for Alex Morgan').click()
  const request = dialog.getByRole('switch', {name: 'Request materials'})
  await request.click()
  await tab('Save permissions').click()
  await expect(dialog.getByText('Permissions saved for Alex Morgan.')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('./dashboard.html#admin')
  await expect(dialog.getByRole('heading', {name: 'Users'})).toBeVisible()
  await expect(page).toHaveURL(/#catalog$/)
  await tab('Edit permissions for Alex Morgan').click()
  await expect(request).not.toBeChecked()
})

test('long views scroll inside the panel and short views fit without scrolling', async ({page}) => {
  await page.setViewportSize({width: 1000, height: 440})
  await page.emulateMedia({colorScheme: 'light'})
  await page.goto('./dashboard.html#catalog')
  const pane = page.locator('.primary-scroll')
  const pills = page.locator('.view-strip')
  const pillBounds = await pills.boundingBox()
  const header = page.locator('.topbar')
  const headerTop = (await header.boundingBox())!.y
  const edgeDepth = () => page.locator('.view-bar').evaluate(el =>
    parseFloat(getComputedStyle(el, '::before').height))
  expect(await edgeDepth()).toBe(0)
  await pane.evaluate(el => el.scrollTo(0, 20))
  await expect.poll(edgeDepth).toBe(20)
  await pane.hover()
  await page.mouse.wheel(0, 1500)
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect((await header.boundingBox())!.y).toBeCloseTo(headerTop)
  expect(await pills.boundingBox()).toEqual(pillBounds)
  expect((await pane.boundingBox())!.y).toBeCloseTo(pillBounds!.y)
  const clearance = await pane.evaluate(el => {
    const style = getComputedStyle(el)
    const track = getComputedStyle(el, '::-webkit-scrollbar-track')
    return {
      bottom: parseFloat(track.marginBottom) || parseFloat(style.marginBottom),
      inset: parseFloat(style.getPropertyValue('--scrollbar-inset')),
    }
  })
  expect(clearance.bottom).toBe(clearance.inset)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(page.viewportSize()!.height)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expect.poll(edgeDepth).toBe(28)
  await page.emulateMedia({colorScheme: 'dark'})
  await expect.poll(edgeDepth).toBe(32)
  await selectTheme(page, 'light')
  await expect.poll(edgeDepth).toBe(28)
  await pills.getByRole('button', {name: 'Carbon steel'}).press('Space')
  expect(await pane.evaluate(el => el.scrollTop)).toBe(0)
  await expect.poll(edgeDepth).toBe(0)
  expect(await pills.boundingBox()).toEqual(pillBounds)
  await pane.evaluate(el => el.scrollTo(0, el.scrollHeight))
  const bottomGap = await page.locator('main').evaluate(el =>
    el.getBoundingClientRect().bottom - el.lastElementChild!.getBoundingClientRect().bottom)
  const inset = await page.locator('main').evaluate(el => parseFloat(getComputedStyle(el).paddingBottom))
  expect(bottomGap).toBeCloseTo(inset)
  await page.goto('./dashboard.html#catalog/al-plate')
  await expect(page.getByRole('heading', {name: 'Aluminum plate', exact: true})).toBeVisible()
  expect(await pane.evaluate(el => el.scrollTop)).toBe(0)
  await page.goto('./dashboard.html#admin')
  await expect(page.getByRole('heading', {name: 'Access restricted'})).toBeVisible()
  expect(await pane.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0)
  const padding = await page.locator('main').evaluate(el => {
    const style = getComputedStyle(el)
    const scroll = el.closest('.primary-scroll')!
    return [parseFloat(style.paddingTop), parseFloat(style.paddingBottom) + parseFloat(getComputedStyle(scroll).marginBottom)]
  })
  expect(padding[0]).toBe(padding[1])
})

test('mobile settings scroll with the browser and only the drawer scrolls independently', async ({page}) => {
  await useAgent(page)
  await page.setViewportSize({width: 640, height: 300})
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html')
  await page.getByRole('button', {name: 'Open navigation'}).click()
  await openSettings(page)
  const dialog = page.getByRole('dialog', {name: 'Settings'})
  const sections = dialog.locator('.settings-nav > .overlay-scroll')
  const content = page.locator('html')
  await expect(content).toHaveCSS('overflow-y', 'auto')
  await expect(sections).toHaveCSS('overflow-y', 'visible')
  await content.evaluate(el => el.scrollTop = 100)
  await expect(content).toHaveJSProperty('scrollTop', 100)
  await expect(sections).toHaveJSProperty('scrollTop', 0)
  await expect(dialog.locator('.settings-toolbar')).toBeInViewport({ratio: 1})
  await dialog.getByRole('button', {name: 'Close settings'}).click()
  await switchUser(page, 'Kevin McCarthy')
  await page.getByRole('button', {name: 'Open navigation'}).click()
  const drawer = page.locator('.sidebar')
  const panel = drawer.locator('.nav-panel')
  const outer = (await drawer.boundingBox())!
  const inner = (await panel.boundingBox())!
  expect(inner.y).toBeGreaterThan(outer.y)
  expect(inner.y + inner.height).toBeLessThan(outer.y + outer.height)
  const fade = await panel.evaluate(el => {
    const top = getComputedStyle(el, '::before')
    const bottom = getComputedStyle(el, '::after')
    return { gradients: [top.backgroundImage, bottom.backgroundImage], top: parseFloat(top.height), bottom: parseFloat(bottom.height) }
  })
  for (const gradient of fade.gradients) expect(gradient).toContain('linear-gradient')
  expect(fade.top).toBeGreaterThan(0)
  expect(fade.top).toBe(fade.bottom)
  const first = (await panel.locator('.nav-link').first().boundingBox())!
  expect(first.y).toBeGreaterThanOrEqual(inner.y + fade.top)
  await panel.evaluate(el => el.scrollTop = el.scrollHeight)
  const last = (await panel.locator('.nav-link').last().boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(inner.y + inner.height - fade.bottom + 1)
  expect(await panel.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await drawer.evaluate(el => el.scrollTop)).toBe(0)
  await openUsers(page)
  await expect(dialog.locator('.settings-panel')).toHaveCSS('overflow-y', 'visible')
  await expect(content).toHaveJSProperty('scrollTop', 0)
  await dialog.getByRole('button', {name: 'Edit permissions for Alex Morgan'}).click()
  const role = dialog.getByRole('combobox', {name: 'Role'})
  await role.evaluate(el => el.scrollIntoView({block: 'center'}))
  const position = await content.evaluate(el => el.scrollTop)
  expect(position).toBeGreaterThan(0)
  if (await hasPicker(page)) {
    await role.click()
    await expect(content).toHaveCSS('overflow-y', 'hidden')
    await page.mouse.move(12, 150)
    await page.mouse.wheel(0, -250)
    await role.locator('option:checked').click()
  } else await role.selectOption(await role.inputValue())
  await expect(content).toHaveCSS('overflow-y', 'auto')
  expect(await content.evaluate(el => el.scrollTop)).toBe(position)
  await content.evaluate(el => el.scrollTop = el.scrollHeight)
  expect(await content.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  await expect(dialog.getByRole('button', {name: 'Add user'})).toBeInViewport()
  const beforeRemoval = await content.evaluate(el => el.scrollTop)
  await dialog.getByRole('button', {name: 'Remove Kyle McCarthy from workspace'}).click()
  const confirmation = dialog.getByRole('dialog', {name: /Remove "Kyle McCarthy"/})
  await expect(content).toHaveCSS('overflow-y', 'hidden')
  await page.mouse.move(2, 150)
  await page.mouse.wheel(0, -250)
  await confirmation.getByRole('button', {name: 'Cancel'}).click()
  await expect(content).toHaveCSS('overflow-y', 'auto')
  expect(await content.evaluate(el => el.scrollTop)).toBe(beforeRemoval)
  await expect(dialog.locator('.settings-toolbar')).toBeInViewport({ratio: 1})
})

test('layout, controls and settings use independent spacing groups', async ({page}) => {
  await page.goto('./dashboard.html')
  await page.locator('.buy-card').first().waitFor()
  for (const pagePadding of [24, 16]) {
    if (pagePadding !== 24) await page.evaluate(value => {
      document.documentElement.style.setProperty('--page-padding-x', value + 'px')
    }, pagePadding)
    const layout = await page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      const pane = rect('.work-body')
      const panel = rect('.nav-panel')
      const link = rect('.nav-link')
      const pill = rect('.view-strip button')
      const card = rect('.sourcing-header')
      const labels = ['.view-strip button span', '.sourcing-intro h1', '#catalog-title', '.buy-card h3', '.buy-compare span']
      const parts = ['.sourcing-intro', '.buy-card > div:last-child']
      const field = document.querySelector('.buy-search input')!
      const search = getComputedStyle(field)
      const start = field.getBoundingClientRect().left + parseFloat(search.borderLeftWidth)
      const glyph = rect('.buy-search > svg')
      const actions = ['.nav-link', '.view-strip button', '.buy-compare']
      return {
        topbarInset: rect('.breadcrumb').left - pane.left - 1,
        topbarPadding: getComputedStyle(document.querySelector('.topbar')!).paddingBlock,
        edges: [link.left - panel.left, pane.left - link.right, pill.top - rect('.topbar').bottom,
          pill.left - pane.left - 1, card.top - pill.bottom, pane.right - card.right - 1],
        text: labels.map(selector => {
          const range = document.createRange()
          range.selectNodeContents(document.querySelector(selector)!)
          return range.getBoundingClientRect().left - card.left - 1
        }),
        padding: parts.map(selector => getComputedStyle(document.querySelector(selector)!).padding),
        search: [search.paddingTop, search.paddingBottom, search.paddingRight],
        leading: [glyph.left - start, start + parseFloat(search.paddingLeft) - glyph.right],
        actions: actions.map(selector => {
          const el = document.querySelector(selector)!
          return {padding: getComputedStyle(el).padding, height: el.getBoundingClientRect().height}
        }),
      }
    })
    expect(layout.topbarPadding).toBe('10px')
    expect(layout.topbarInset).toBe(pagePadding + 17)
    expect(layout.edges.map(Math.round)).toEqual([15, 15, 12, pagePadding + 6, 12, pagePadding])
    expect(layout.text).toEqual(Array(5).fill(16))
    expect(layout.padding).toEqual(['16px', '16px'])
    expect(layout.search).toEqual(['4px', '4px', '12px'])
    expect(layout.leading).toEqual([12, 8])
    expect(layout.actions.map(action => action.padding.split(' ').map(value => Math.round(parseFloat(value))))).toEqual([
      [4, 8], [5, 10], [4, 8],
    ])
    expect(layout.actions.map(action => action.height)).toEqual([36, 32, 36])
  }
  for (const gap of ['8px', '12px']) {
    if (gap !== '8px') await page.evaluate(value => document.documentElement.style.setProperty('--nav-control-gap', value), gap)
    await expect(page.locator('.topbar')).toHaveCSS('padding-bottom', gap === '8px' ? '10px' : gap)
    await expect(page.locator('.rail-footer')).toHaveCSS('row-gap', gap)
    await expect(page.locator('.rail-group').first()).toHaveCSS('row-gap', gap)
    await expect(page.locator('.view-strip')).toHaveCSS('column-gap', gap)
  }
  await page.evaluate(() => document.documentElement.style.removeProperty('--nav-control-gap'))
  await page.locator('.rail-profile').click()
  await page.getByRole('menuitem', {name: /^Settings$/}).click()
  const panel = page.locator('.settings-panel')
  await expect(panel).toBeVisible()
  for (const inset of [16, 24]) {
    const edges = await panel.evaluate((el, padding) => {
      document.documentElement.style.setProperty('--page-padding-x', padding + 'px')
      const pane = el.getBoundingClientRect()
      const card = el.querySelector('.settings-card')!.getBoundingClientRect()
      return [card.left - pane.left, pane.right - card.right]
    }, inset)
    expect(edges).toEqual([inset, inset])
  }
})

test('primary panels share one gap when side by side and stacked', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html')
  await switchUser(page, 'Kyle McCarthy')
  await expect(page.locator('.mg-split')).toBeVisible()

  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({width, height: 900})
    for (const gap of [width <= 760 ? 12 : 16, 20]) {
      const distances = await page.evaluate(value => {
        const style = document.documentElement.style
        if (value !== 20) style.removeProperty('--card-gap')
        else style.setProperty('--card-gap', value + 'px')
        const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const revenue = bounds('.mg-split > .mg-revenue')
        const capital = bounds('.mg-split > .mg-padding')
        const callout = bounds('.mg-review-callout')
        const split = bounds('.mg-split')
        return [
          innerWidth > 1150 ? capital.left - revenue.right : capital.top - revenue.bottom,
          callout.top - bounds('.mg-metrics').bottom,
          split.top - callout.bottom,
          bounds('.mg-split + .mg-panel').top - split.bottom,
        ]
      }, gap)
      for (const distance of distances) expect(distance).toBeCloseTo(gap)
    }
  }
})

test('long selected labels wrap with space for the checkmark on narrow screens', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html')
  await openSettings(page)
  await page.setViewportSize({width: 320, height: 440})
  const home = page.getByLabel('Default home view')
  if (!await home.isVisible()) await page.getByRole('button', {name: 'General', exact: true}).click()
  // Exercise the shared picker with a label longer than the sample view names.
  const selected = home.locator('option:checked')
  await selected.evaluate(el => { el.textContent = 'Operations and manufacturing supply chain management' })
  if (!await hasPicker(page)) {
    await expect(home).toBeInViewport()
    expect(await home.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true)
    return
  }
  await home.click()
  await expect(selected).toBeInViewport()
  const row = await selected.evaluate(el => {
    const label = document.createRange()
    label.selectNodeContents(el)
    return {
      lines: label.getClientRects().length,
      height: el.getBoundingClientRect().height,
      overflow: el.scrollWidth - el.clientWidth,
      mark: getComputedStyle(el, '::after').visibility,
    }
  })
  expect(row.lines).toBeGreaterThan(1)
  expect(row.height).toBeGreaterThan(32) // Wrapped options grow beyond the single-line height.
  expect(row.overflow).toBe(0)
  expect(row.mark).toBe('visible')
  await page.keyboard.press('Escape')
  await expect(home).toBeFocused()
})

test('wrapped view pills line up with the heading on every row', async ({page}) => {
  await useAgent(page)
  await page.setViewportSize({width:761, height:860})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
  for (const route of ['finance','approvals','catalog']) {
    await page.goto('./dashboard.html#' + route)
    const agent = page.locator('.agent-button')
    await expect(agent).toBeVisible()
    if (await agent.getAttribute('aria-expanded') !== 'true') await agent.click()
    await expect(agent).toHaveAttribute('aria-expanded','true')
    const strip = page.locator('.view-strip')
    await expect(strip).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const buttons = strip.getByRole('button')
    expect((await buttons.last().boundingBox())!.y).toBeGreaterThan((await buttons.first().boundingBox())!.y)
    await checkPillAlignment(strip)
  }
})

test('wide screens keep the toggle with the content and the bell opposite the logo', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.setViewportSize({width: 2160, height: 1080})
  await page.goto('./dashboard.html')
  await checkTopbarAlignment(page)
  await page.getByRole('separator', {name: 'Resize sidebar'}).press('Enter')
  await checkTopbarAlignment(page)
})

async function checkSwitchPill(dot: Locator, touch = false) {
  // A scaled circle has the same bounding box but elliptical ends.
  await expect(dot).toHaveCSS('width', touch ? '20px' : '16px')
  await expect(dot).toHaveCSS('height', touch ? '18px' : '14px')
  await expect(dot).toHaveCSS('border-radius', touch ? '9px' : '7px')
  await expect(dot).toHaveCSS('transform', 'none')
}

for (const theme of ['light', 'dark'] as const) {
  test(`permission switches slide and change color together in ${theme} mode`, async ({page}) => {
    await page.emulateMedia({colorScheme: theme, reducedMotion: 'no-preference'})
    await page.goto('./dashboard.html')
    await switchUser(page, 'Kevin McCarthy')
    await openUsers(page)
    const editor = await openMemberPermissions(page, 'Alex Morgan')
    const row = editor.locator('.setting-toggle-row').first()
    const control = row.getByRole('switch')
    const dot = row.locator('.setting-switch-dot')
    const position = () => dot.evaluate(el => parseFloat(getComputedStyle(el).left))
    const fill = () => control.evaluate(el => getComputedStyle(el).backgroundColor)
    const startColor = await fill()
    expect(await row.evaluate(el => el.getAnimations({subtree: true}).length)).toBe(0)
    const trackBounds = (await control.boundingBox())!
    expect(trackBounds).toMatchObject({width:36, height:20})
    async function checkOuterGap() {
      await checkSwitchPill(dot)
      const box = (await dot.boundingBox())!
      const gap = await control.isChecked() ? trackBounds.x + trackBounds.width - box.x - box.width : box.x - trackBounds.x
      expect(gap).toBeCloseTo(3)
      expect(box.y + box.height / 2).toBeCloseTo(trackBounds.y + trackBounds.height / 2)
    }
    const dotWidth = () => dot.evaluate(el => el.getBoundingClientRect().width)
    expect(await dotWidth()).toBe(14)
    const growingEdge = await control.isChecked() ? 'left' : 'right'
    await observeMotion(dot, growingEdge)
    await control.hover()
    await expect(dot).toHaveAttribute('data-motion-finished', growingEdge)
    expect(await dotWidth()).toBe(16)
    await checkOuterGap()
    expect((await dot.boundingBox())!.height).toBe(14)
    expect(await control.boundingBox()).toEqual(trackBounds)
    const start = await position()
    await observeMotion(dot, 'left')
    await observeMotion(control, 'backgroundColor')
    await control.press('Space')
    await expect(dot).toHaveAttribute('data-motion-finished', 'left')
    await expect(control).toHaveAttribute('data-motion-finished', 'backgroundColor')
    const endColor = await fill()
    expect(endColor).not.toBe(startColor)
    expect(await control.isChecked() ? endColor : startColor).toBe(theme === 'light' ? 'rgb(20, 92, 204)' : 'rgb(145, 190, 255)')
    const thumbFill = (await colors(dot)).fill
    for (const track of [startColor, endColor]) expect(contrast(thumbFill, track)).toBeGreaterThanOrEqual(3)
    const end = await position()
    expect(Math.abs(end - start)).toBe(trackBounds.width - trackBounds.height - 2)
    expect(await dotWidth()).toBe(16)
    await checkOuterGap()
    await row.locator('strong').hover()
    await expect.poll(dotWidth).toBe(14)
    expect(await control.boundingBox()).toEqual(trackBounds)

    // Pause at a known intermediate frame to test a reversal independent of machine speed.
    await page.addStyleTag({content: '.setting-switch-track { --switch-duration-ms: 2000; }'})
    const slowHover = await page.addStyleTag({content: '.setting-switch-track { --switch-hover-ms: 2000; }'})
    await control.hover()
    await expect.poll(() => dot.evaluate(el => el.getAnimations().length)).toBeGreaterThan(0)
    const on = await control.isChecked()
    const samples = await dot.evaluate(el => {
      const motion = el.getAnimations()[0]
      motion.pause()
      const track = el.parentElement!.getBoundingClientRect()
      const frames = [0, 500, 1000, 1500, 2000].map(time => {
        motion.currentTime = time
        const box = el.getBoundingClientRect()
        return {top:box.top - track.top, height:box.height, width:box.width,
          left:box.left - track.left, right:track.right - box.right}
      })
      motion.finish()
      return frames
    })
    await slowHover.evaluate(style => { style.parentNode?.removeChild(style) })
    for (const frame of samples) {
      expect(frame.top).toBe(3)
      expect(frame.height).toBe(14)
      expect(on ? frame.right : frame.left).toBeCloseTo(3)
    }
    expect(samples[0].width).toBe(14)
    expect(samples[4].width).toBe(16)
    expect(samples[2].width).toBeCloseTo(15)
    await control.press('Space')
    await row.evaluate(el => {
      for (const animation of el.getAnimations({subtree: true})) {
        animation.pause()
        animation.currentTime = 1000
      }
    })
    const middle = await position()
    const middleColor = await fill()
    expect([startColor, endColor]).not.toContain(middleColor)
    expect(middle).toBeCloseTo((start + end) / 2)
    await control.press('Space')
    const reversedFrom = await dot.evaluate(el => {
      const frame = el.getAnimations().map(a => (a.effect as KeyframeEffect).getKeyframes()[0]).find(f => 'left' in f)!
      return parseFloat(String(frame.left))
    })
    expect(reversedFrom).toBeCloseTo(middle)
    const reversedColor = await control.evaluate(el => {
      const effect = el.getAnimations()[0].effect as KeyframeEffect
      return effect.getKeyframes()[0].backgroundColor
    })
    expect(reversedColor).toBe(middleColor)
    await page.emulateMedia({reducedMotion: 'reduce'})
    await expect.poll(position).toBe(end)
    expect(await fill()).toBe(endColor)
    await control.press('Space')
    expect(await position()).toBe(start)
    expect(await fill()).toBe(startColor)
    await row.locator('strong').hover()
    await expect.poll(dotWidth).toBe(14)
    await control.hover()
    await expect.poll(dotWidth).toBe(16)
    await checkOuterGap()
    expect(await control.boundingBox()).toEqual(trackBounds)
    expect(await row.evaluate(el => el.getAnimations({subtree: true}).length)).toBe(0)
  })
}

for (const width of [390, 1090]) {
  test(`editor reversals and list resizing release measured sizes at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 850})
    await page.emulateMedia({reducedMotion: 'no-preference'})
    await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
    await page.goto('./dashboard.html#orders')
    const list = page.locator('.buy-orders-grid')
    await observeMotion(list, 'height')
    await page.getByLabel('Search orders').fill('1041')
    await expect(list).toHaveAttribute('data-motion-finished', 'height')
    await expect.poll(() => list.evaluate(node => node.style.height)).toBe('')
    if (width < 761) await page.locator('.mobile-toggle').click()
    await openUsers(page)
    await page.addStyleTag({content: ':root { --disclosure-duration-ms: 4000; }'})
    const toggle = page.getByRole('button', {name: 'Edit permissions for Alex Morgan'})
    const editor = page.getByRole('form', {name: 'Permissions for Alex Morgan'}).locator('..')
    await toggle.click()
    const start = await editor.evaluate(node => {
      const animation = node.getAnimations()[0]
      animation.pause()
      animation.currentTime = 2000
      return {height: node.getBoundingClientRect().height, full: node.scrollHeight}
    })
    expect(start.height).toBeCloseTo(start.full / 2, 0)
    await toggle.press('Enter')
    const closing = page.locator('.settings-list [inert]:has(.mg-permission-form)')
    const reversal = await closing.evaluate(node => {
      const effect = node.getAnimations()[0].effect as KeyframeEffect
      return {from: parseFloat(String(effect.getKeyframes()[0].height)), duration: Number(effect.getTiming().duration)}
    })
    expect(reversal.from).toBeCloseTo(start.height, 0)
    expect(reversal.duration).toBeCloseTo(2000, -1)
    await toggle.press('Enter')
    await page.emulateMedia({reducedMotion: 'reduce'})
    await expect.poll(() => editor.evaluate(node => [node.style.height, node.getAnimations().length])).toEqual(['', 0])
    await expect(editor).not.toHaveAttribute('inert', '')
    await toggle.press('Enter')
    await expect(page.locator('.mg-permission-form')).toHaveCount(0)
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`directory and quote checkboxes and stars share states and panel insets on desktop and touch in ${theme} mode`, async ({browser}) => {
    for (const [width, touch] of [[1280, false], [390, false], [341, true], [320, true]] as const) {
      const page = await browser.newPage({colorScheme:theme, hasTouch:touch, isMobile:touch && browser.browserType().name() !== 'firefox',
        viewport:{width, height:850}, reducedMotion:'reduce'})
      try {
        await seedNotices(page)
        await page.goto('./dashboard.html#suppliers')
        const star = page.getByRole('button', {name:'Prefer Ryerson', exact:true})
        const filter = page.getByRole('checkbox', {name:'Preferred only', exact:true})
        const grey = theme === 'dark' ? 'rgb(172, 173, 176)' : 'rgb(82, 82, 87)'
        const starInk = theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'
        async function checkStar(selected: boolean) {
          const icon = star.locator('svg')
          await expect(star).toHaveAttribute('aria-pressed', String(selected))
          await expect(star).toHaveText('')
          await expect(page.locator(':is(.supplier-star, .preferred-filter):is([data-tooltip], [data-tooltip-label], [title])')).toHaveCount(0)
          await expect(icon).toHaveCSS('fill', selected ? starInk : 'none')
          await expect(icon).toHaveCSS('stroke', selected ? starInk : grey)
          const background = (await colors(star)).fill
          expect(background).toBe('rgba(0, 0, 0, 0)')
          if (!touch) {
            await star.hover()
            await expect(icon).toHaveCSS('stroke', selected || width > 760 ? starInk : grey)
            await expect(icon).toHaveCSS('fill', selected ? starInk : 'none')
            await expect(icon).toHaveCSS('fill-opacity', selected && width > 760 ? '0.8' : '1')
            await expect(star).toHaveCSS('background-color', background)
            await page.mouse.move(0, 0)
          }
        }
        async function checkFilter(cards: Locator) {
          await expect(cards.first()).toBeVisible()
          const count = await cards.count()
          await expect(filter).not.toBeChecked()
          await expect(page.locator('.preferred-filter svg')).toHaveCount(0)
          if (width <= 760) await expect(page.locator('.preferred-filter')).toHaveCSS('height', '44px')
          if (touch) await page.locator('.preferred-filter span').tap()
          else await filter.press('Space')
          await expect(filter).toBeChecked()
          await expect(cards).toHaveCount(2)
          await expect(star).toHaveCount(0)
          if (touch) await filter.tap()
          else {
            await filter.click()
            await page.mouse.move(0, 0)
          }
          await expect(cards).toHaveCount(count)
          await expect(filter).not.toBeChecked()
          await checkStar(false)
        }
        await checkFilter(page.locator('.directory-card'))
        if (touch) await star.tap()
        else await star.press('Space')
        await checkStar(true)
        await expect(page.locator('.directory-card :is(h3, button:not(.supplier-star))')).toHaveCount(0)
        const positions = await page.locator('.shell-page').evaluate(node =>
          ['header h1', 'header p', '.preferred-filter', '.directory-card h2', '.source-link'].map(selector => {
            const el = node.querySelector(selector)!
            return el.getBoundingClientRect().left + el.clientLeft + parseFloat(getComputedStyle(el).paddingLeft)
          }))
        expect(new Set(positions).size).toBe(1)
        const card = page.locator('.directory-card').first()
        const padding = width <= 760 ? '12px' : '16px'
        await expect(card).toHaveCSS('padding', padding)
        await page.goto('./dashboard.html#catalog/al-plate')
        await expect(page.locator('.buy-quote').first()).toHaveCSS('padding', padding)
        await checkStar(true)
        if (touch) await star.tap()
        else {
          await star.click()
          await page.mouse.move(0, 0)
        }
        await checkFilter(page.locator('.buy-quote'))
        if (width === 320) {
          const sort = page.getByLabel('Sort by')
          await sort.selectOption('lead')
          await expect(sort).toHaveCSS('height', '44px')
          await expect(page.locator('.preferred-filter')).toHaveCSS('height', '44px')
        }
        await page.goto('./dashboard.html#suppliers')
        await expect(star).toHaveAttribute('aria-pressed', 'false')
        await page.locator('.bell-button').click()
        await expect(page.locator('.notice-list article').first()).toHaveCSS('padding', padding)
      } finally {
        await page.close()
      }
    }
  })
}

test('wrapping desktop controls stay visible as either pane opens and closes', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'})
  // At 1280px both pane toggles cross the shared quote and filter breakpoint.
  await page.setViewportSize({width:1280, height:900})
  await page.goto('./dashboard.html#catalog/al-plate')
  await page.locator('.buy-controls').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.addStyleTag({content:'.workspace { --nav-duration-ms:5000; }'})
  for (const toggle of ['.bell-button', '.sidebar-resizer', '.sidebar-resizer', '.bell-button']) {
    const result = await page.evaluate(async selector => {
      const label = document.querySelector('.buy-controls label:nth-child(3)')!
      const rect = () => label.getBoundingClientRect()
      const rowTop = () => rect().top - label.parentElement!.getBoundingClientRect().top
      const start = rowTop()
      const control = document.querySelector<HTMLElement>(selector)!
      if (control instanceof HTMLButtonElement) control.click()
      else control.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}))
      await Promise.resolve()
      const animations = document.getAnimations()
      animations.forEach(a => a.pause())
      const samples = Array.from({length:11}, (_, index) => {
        for (const a of animations) a.currentTime = index / 10 * Number(a.effect!.getTiming().duration)
        return {x:rect().x, visible:[label, label.querySelector('svg')!].every(el =>
          getComputedStyle(el).opacity === '1' && getComputedStyle(el).visibility === 'visible')}
      })
      const travel = Math.abs(rowTop() - start)
      animations.forEach(a => a.finish())
      return {samples, travel}
    }, toggle)
    expect(result.travel).toBeGreaterThan(15)
    expect(result.samples.every(sample => sample.visible)).toBe(true)
    expect(new Set(result.samples.map(sample => sample.x)).size).toBeGreaterThan(4)
  }
})

test('Finance pairs metrics and stacks the chart, capital and lender panels when notifications narrow the pane', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'finance'))
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#finance')
  const cards = page.locator('.mg-metric')
  await expect(cards).toHaveCount(4)
  await page.evaluate(() => document.fonts.ready)
  const checkLenders = async (stacked: boolean) => {
    const layout = await page.locator('.mg-lenders').evaluate(node => {
      const [first, second] = Array.from(node.children, child => child.getBoundingClientRect())
      return {
        stacked: second.top > first.top,
        gap: second.top > first.top ? second.top - first.bottom : second.left - first.right,
        fits: Array.from(node.children).every(child => child.scrollWidth <= child.clientWidth),
      }
    })
    expect(layout).toEqual({stacked, gap: expect.closeTo(0, 2), fits: true})
  }
  const checkLayout = async (columns?: number) => {
    const available = await page.locator('.work-body').evaluate(node => node.clientWidth)
    columns ??= available < 496 ? 1 : available < 976 ? 2 : 4
    const stacked = available < 816
    const positions = await cards.evaluateAll(nodes => nodes.map(card => {
      const label = card.querySelector('span')!
      const box = card.getBoundingClientRect()
      const offsets = Array.from(card.children, child => child.getBoundingClientRect().top - box.top)
      return {x: box.left, y: box.top, offsets, height: box.height,
        lines: (() => {
          const text = document.createRange()
          text.selectNodeContents(label)
          return new Set(Array.from(text.getClientRects(), rect => rect.top)).size
        })()}
    }))
    expect(positions.map(p => p.lines)).toEqual([1, 1, 1, 1])
    for (const card of positions) {
      expect(card.offsets).toEqual(positions[0].offsets.map(y => expect.closeTo(y, 1)))
      expect(card.height).toBeCloseTo(positions[0].height, 1)
    }
    expect(new Set(positions.map(p => p.x)).size).toBe(columns)
    expect(new Set(positions.map(p => p.y)).size).toBe(4 / columns)

    const split = await page.locator('.mg-split').evaluate(node => {
      const [revenue, capital] = Array.from(node.children, child => child.getBoundingClientRect())
      const labels = Array.from(node.querySelectorAll('.mg-bar span'), label => label.getBoundingClientRect())
      return {
        stacked: capital.top > revenue.top,
        gap: capital.top > revenue.top ? capital.top - revenue.bottom : capital.left - revenue.right,
        labelsFit: labels.every((box, i) => box.left >= revenue.left && box.right <= revenue.right &&
          (!i || box.left > labels[i - 1].right)),
      }
    })
    expect(split).toEqual({stacked, gap: expect.closeTo(16, 2), labelsFit: true})
    await checkLenders(stacked)
  }
  await checkLayout(4)
  await page.locator('.bell-button').click()
  await checkLayout(2)
  await page.locator('.sidebar-resizer').press('Enter')
  await checkLayout(2)
  await page.setViewportSize({width: 1536, height: 900})
  await checkLayout(4)
  await page.locator('.sidebar-resizer').press('Enter')
  for (const width of [761, 1025, 1037, 1061, 1084, 1085, 1090, 1280, 1500, 1600, 1920]) {
    await page.setViewportSize({width, height: 900})
    // WebKit applies the container query after the viewport resize event.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await checkLayout()
  }

  await page.getByRole('button', {name: 'Lenders', exact: true}).click()
  await page.setViewportSize({width: 1280, height: 900})
  await checkLenders(true)
  await page.locator('.bell-button').click()
  await checkLenders(false)
})

test('Purchase approvals pair the details in both queues when notifications narrow the desktop pane', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'finance'))
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#approvals')
  const requests = page.locator('.mg-approvals article')
  await expect(requests).toHaveCount(1)
  await page.evaluate(() => document.fonts.ready)
  const checkDetails = async (columns: number) => {
    for (const request of await requests.all()) {
      const layout = await request.evaluate(el => {
        const fields = Array.from(el.querySelectorAll('dl > div'), item => item.getBoundingClientRect())
        const submitted = el.querySelector('dl > div:nth-child(2) dd')!
        const date = document.createRange()
        date.selectNodeContents(submitted)
        return {
          columns: new Set(fields.map(field => field.left)).size,
          rows: new Set(fields.map(field => field.top)).size,
          dateLines: date.getClientRects().length,
          fits: el.scrollWidth <= el.clientWidth,
        }
      })
      expect(layout).toEqual({columns, rows: 4 / columns, dateLines: 1, fits: true})
    }
  }
  await checkDetails(4)
  await page.locator('.bell-button').press('Enter')
  await checkDetails(2)
  await page.locator('.sidebar-resizer').press('Enter')
  await checkDetails(4)
  await page.locator('.sidebar-resizer').press('Enter')
  await page.setViewportSize({width: 1025, height: 900})
  await checkDetails(2)
  await page.getByRole('button', {name: /Decision history/}).click()
  await expect(requests).toHaveCount(2)
  await checkDetails(2)
  await page.setViewportSize({width: 1600, height: 900})
  await checkDetails(2)
  await page.setViewportSize({width: 1680, height: 900})
  await checkDetails(4)
})

test('Finance keeps invoice and financing details visible when the desktop pane narrows', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'finance'))
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('./dashboard.html#finance')
  await page.getByRole('button', {name: 'Request financing'}).click()
  await page.getByRole('spinbutton').fill('2500')
  await page.getByLabel('Purpose').fill('Fixture production for the next assembly run')
  await page.getByRole('button', {name: 'Submit demo request'}).click()
  const tables = page.locator('.mg-scroll:visible')
  await expect(tables).toHaveCount(2)
  await expect(page.locator('.mg-panel .mg-add-trigger')).toBeVisible()
  const checkRecords = async (compact: boolean) => {
    for (const table of await tables.all()) {
      const row = table.locator('tbody tr').first()
      await expect(row).toHaveCSS('display', compact ? 'grid' : 'table-row')
      expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      for (const cell of await row.locator('td').all()) await expect(cell).toBeVisible()
      const amountsFit = await table.evaluate(el => {
        const bounds = el.getBoundingClientRect()
        return Array.from(el.querySelectorAll('tbody .numeric')).every(cell => {
          const amount = document.createRange()
          // Count only the rendered text lines, excluding the inline currency wrapper.
          amount.selectNodeContents(cell.querySelector('.money')!)
          const box = amount.getBoundingClientRect()
          return amount.getClientRects().length === 1 && box.left >= bounds.left && box.right <= bounds.right + 1
        })
      })
      expect(amountsFit).toBe(true)
    }
  }
  await checkRecords(false)
  await page.locator('.bell-button').press('Enter')
  await checkRecords(true)
  await page.locator('.sidebar-resizer').press('Enter')
  await checkRecords(false)
  await page.setViewportSize({width: 761, height: 900})
  await checkRecords(true)
  for (const name of ['Invoices', 'Financing']) {
    await page.getByRole('button', {name, exact: true}).click()
    await expect(tables).toHaveCount(1)
    await checkRecords(true)
  }
})

for (const mobile of [false, true]) {
  test(`shared content stays mounted and opaque during ${mobile ? 'mobile' : 'desktop'} interactions`, async ({browser}) => {
    const page = await browser.newPage({hasTouch: mobile, isMobile:mobile && browser.browserType().name() !== 'firefox', reducedMotion: 'no-preference',
      viewport: {width: mobile ? 390 : 1440, height: 850}})
    const activate = (control: Locator) => mobile ? control.tap() : control.click()
    try {
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
      await page.goto('./dashboard.html#finance')
      await page.locator('.mg-metrics').waitFor()
      const stable = await page.evaluateHandle(() => {
        const selectors = ['#main-content', '.mg-page-title', '.mg-caption', '.view-strip', '.topbar', '.sidebar', '.rail-profile', '.mg-scroll table']
        const nodes = selectors.map(selector => document.querySelector(selector)!)
        return nodes
      })
      await observeMotion(page.locator('#main-content'), 'opacity')
      const pills = page.getByRole('navigation', {name: 'Financial views'})
      for (const name of ['Invoices', 'Lenders', 'Financing', 'Overview']) {
        await activate(pills.getByRole('button', {name, exact: true}))
        await expect(pills.getByRole('button', {name, exact: true})).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('#main-content')).not.toHaveAttribute('data-motion-started', 'opacity')
      }
      await activate(page.locator('.bell-button'))
      await activate(page.getByRole('button', {name: 'Unread only'}))
      await activate(page.locator('.bell-button'))
      if (mobile) {
        await activate(page.getByRole('button', {name: 'Open navigation'}))
        await activate(page.getByRole('button', {name: 'Close navigation'}))
      }
      await expect(pills).toBeVisible()
      expect(await stable.evaluate(nodes => nodes.every(node => node.isConnected))).toBe(true)
      await page.goto('./dashboard.html#catalog/al-plate')
      const quote = page.locator('.buy-quote').filter({hasText: 'NOX Metals'})
      await expect(quote).toBeVisible()
      const retained = await quote.evaluateHandle(node => node)
      await observeMotion(quote, 'opacity')
      await page.getByLabel('Sort by').selectOption('lead')
      await activate(page.locator('.preferred-filter'))
      await expect(quote).toBeVisible()
      expect(await retained.evaluate(node => node.isConnected)).toBe(true)
      await expect(quote).not.toHaveAttribute('data-motion-started', 'opacity')
    } finally { await page.close() }
  })
}

test('desktop pane resizing keeps wrapped copy, card icons and actions in step in both directions', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
  await page.emulateMedia({reducedMotion:'no-preference'})
  for (const [width, route, selector] of [
    [1090, 'finance', '.mg-metric svg'],
    [1280, 'finance', '.mg-metric > strong'],
    [1440, 'finance', '.mg-metric > strong'],
    [1090, 'catalog/al-plate', '.buy-quote .supplier-star svg'],
    [1090, 'suppliers', '.source-link svg'],
    [1280, 'catalog', '.buy-compare svg'],
  ] as const) {
    await page.setViewportSize({width, height: 920})
    await page.goto('./dashboard.html#' + route)
    await page.locator(selector).first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.addStyleTag({content: '.workspace { --nav-duration-ms:5000; }'})
    for (const toggle of ['.bell-button', '.sidebar-resizer', '.sidebar-resizer', '.bell-button']) {
      const frames = await page.evaluate(async ({selector, toggle}) => {
        const subject = document.querySelector(selector)!
        const pane = document.querySelector('.work-body')!
        const metrics = Array.from(document.querySelectorAll('.mg-metric'))
        const read = () => {
          const {left, top, width} = subject.getBoundingClientRect()
          const rows = metrics.map(card => {
            const origin = card.getBoundingClientRect().top
            return Array.from(card.children, child => child.getBoundingClientRect().top - origin)
          })
          return {left, top, width, paneWidth: pane.getBoundingClientRect().width, rows}
        }
        const start = read()
        const control = document.querySelector<HTMLElement>(toggle)!
        if (control instanceof HTMLButtonElement) control.click()
        else control.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}))
        await Promise.resolve()
        const tracks = document.getAnimations()
        tracks.forEach(a => a.pause())
        const samples = [0, .25, .5, .75, 1].map(t => {
          tracks.forEach(a => a.currentTime = Number(a.effect!.getTiming().duration) * t)
          return read()
        })
        tracks.forEach(a => a.finish())
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
        return {start, samples, end: read()}
      }, {selector, toggle})
      const {start, samples, end} = frames
      // Mixed one- and two-line headings must not offset amounts or descriptions.
      if (route === 'finance' && width >= 1280) {
        for (const frame of [start, ...samples, end]) {
          expect(frame.rows).toHaveLength(4)
          for (const row of frame.rows) expect(row).toEqual(frame.rows[0].map(y => expect.closeTo(y, 1)))
        }
      }
      // Compare with actual pane travel so the test also works if easing changes.
      expect(samples[2].paneWidth).toBeCloseTo((start.paneWidth + end.paneWidth) / 2, 0)
      for (const [i, sample] of samples.entries()) {
        const t = (sample.paneWidth - start.paneWidth) / (end.paneWidth - start.paneWidth)
        for (const key of ['left', 'top'] as const) {
          const expected = start[key] + (end[key] - start[key]) * t
          expect(Math.abs(samples[i][key] - expected), `${route} ${width} ${toggle} ${key} at ${t}`).toBeLessThan(1.5)
        }
        if (selector.endsWith('svg')) expect(samples[i].width).toBe(start.width)
      }
      await expect(page.locator('[data-moving-row]')).toHaveCount(0)
    }
  }
})

test('narrow desktop panes keep controls and amounts inside cards throughout notification resizing', async ({page}) => {
  await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
  await page.emulateMedia({reducedMotion: 'no-preference'})
  for (const [width, route, selector] of [[1090, 'catalog/al-plate', '.buy-quote'], [1280, 'finance', '.mg-metric']] as const) {
    await page.setViewportSize({width, height: 840})
    await page.goto('./dashboard.html#' + route)
    await page.locator(selector).first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.addStyleTag({content: '.workspace { --nav-duration-ms: 5000; }'})
    await page.locator('.bell-button').click()
    const overflow = await page.evaluate(selector => {
      const animations = document.getAnimations()
      animations.forEach(a => a.pause())
      const cards = Array.from(document.querySelectorAll(selector))
      const samples = [0, .25, .5, .75, 1].map(fraction => {
        for (const a of animations) a.currentTime = fraction * Number(a.effect!.getTiming().duration)
        return Math.max(...cards.map(card => card.scrollWidth - card.clientWidth))
      })
      animations.forEach(a => a.finish())
      return samples
    }, selector)
    expect(Math.max(...overflow)).toBeLessThanOrEqual(1)
    await page.locator('.bell-button').click()
    await page.evaluate(() => document.getAnimations().forEach(a => a.finish()))
    await expect(page.locator('.inbox-panel')).toBeHidden()
  }
})

test('pane and drawer motion stays separate from layout and releases measurements', async ({page}) => {
  await page.goto('./dashboard.html#catalog')
  await page.addStyleTag({content: '.workspace { --nav-duration-ms:10000; }'})
  for (const mobile of [false, true]) {
    await page.setViewportSize({width: mobile ? 390 : 1280, height: 844})
    await page.emulateMedia({reducedMotion: 'no-preference'})
    const panel = page.locator(mobile ? '.sidebar' : '.inbox-panel')
    const trigger = page.locator(mobile ? '.mobile-toggle' : '.bell-button')
    // WebKit can dispatch Enter before delivering resize and motion preference changes.
    // Check the rendered control on a frame with motion enabled before opening it.
    await expect.poll(() => trigger.evaluate(async button => {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      return button.getClientRects().length > 0 && matchMedia('(prefers-reduced-motion: no-preference)').matches
    })).toBe(true)
    await trigger.press('Enter')
    const properties = await panel.evaluate(node => node.getAnimations().map(animation => {
      animation.pause()
      animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
      return Object.keys((animation.effect as KeyframeEffect).getKeyframes()[0])
    }))
    const movement = properties.find(keys => keys.includes('transform'))!
    expect(movement).toContain('opacity')
    for (const key of ['width', 'height', 'visibility']) expect(movement).not.toContain(key)
    if (!mobile) expect(properties.some(keys => keys.includes('width') && keys.includes('height'))).toBe(true)
    await expect(panel).toHaveCSS('opacity', '0.5')
    await page.emulateMedia({reducedMotion: 'reduce'})
    await expect(panel).toHaveCSS('opacity', '1')
    expect(await panel.evaluate(node => [node.getAnimations().length, node.style.width, node.style.height, node.style.transform]))
      .toEqual([0, '', '', ''])
    await (mobile ? panel.locator('.menu-close') : trigger).press('Enter')
    await expect(panel).toHaveCSS('opacity', '0')
  }
})

test('sections, the desktop sidebar, and the mobile drawer animate in both directions', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.addInitScript(() => localStorage.setItem('codename.navigation.v1.ops.sidebar.compact', 'full'))
  await page.goto('./dashboard.html')
  async function checkTransition(element: Locator, property: string, toggle: Locator) {
    await observeMotion(element, property)
    await toggle.press('Enter')
    await expect(element).toHaveAttribute('data-motion-finished', property)
  }

  const group = page.getByRole('region', {name: 'Procurement'})
  const disclosure = group.getByRole('button')
  const body = group.locator('.nav-section-body')
  const sidebar = page.locator('.sidebar')
  const desktopToggle = page.getByRole('separator', {name: 'Resize sidebar'})
  await checkTransition(body, 'gridTemplateRows', disclosure)
  expect((await body.boundingBox())!.height).toBe(0)
  await checkTransition(body, 'gridTemplateRows', disclosure)
  // The panel stays laid out behind the clip, including when it is fully hidden.
  const toolbarLayout = () => sidebar.locator('.rail-brand, .area-rail a, .rail-profile, .workspace-name, .nav-disclosure, .nav-link')
    .evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()))
  const expanded = await toolbarLayout()
  await checkTransition(sidebar, 'width', desktopToggle)
  expect(await toolbarLayout()).toEqual(expanded)
  await checkTransition(sidebar, 'width', desktopToggle)
  expect(await toolbarLayout()).toEqual(expanded)
  await page.setViewportSize({width: 390, height: 844})
  await expect(sidebar).toBeHidden()
  const grid = page.locator('.menu-icon')
  const gridPosition = await grid.boundingBox()
  for (const name of ['Open navigation', 'Close navigation']) {
    await checkTransition(sidebar, 'transform', page.getByRole('button', {name}))
    expect(await grid.boundingBox()).toEqual(gridPosition)
  }

  await page.emulateMedia({reducedMotion: 'reduce'})
  async function checkImmediate(toggle: Locator) {
    const active = await toggle.evaluate(async button => {
      if (button instanceof HTMLButtonElement) button.click()
      else button.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}))
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      return document.getAnimations().filter(animation => animation.playState === 'running').length
    })
    expect(active).toBe(0)
  }
  await checkImmediate(page.getByRole('button', {name: 'Open navigation'}))
  await checkImmediate(page.getByRole('button', {name: 'Close navigation'}))
  await page.setViewportSize({width: 1440, height: 920})
  // Both layouts have the same disclosure. Wait for the desktop navigation to mount.
  await expect(desktopToggle).toBeVisible()
  await checkImmediate(disclosure)
  expect((await body.boundingBox())!.height).toBe(0)
  await checkImmediate(desktopToggle)
  await expect(page.locator('.nav-panel')).toBeHidden()
})

test('a repeat click reverses navigation from its current position', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.addInitScript(() => localStorage.setItem('codename.navigation.v1.ops.sidebar.compact', 'full'))
  await page.goto('./dashboard.html')
  // Seek to the same intermediate frame even on a busy test machine.
  await page.addStyleTag({content: '.workspace { --nav-duration-ms:1800; --disclosure-duration-ms:1800; }'})

  async function reverse(toggle: Locator, moving: Locator, dimension: 'height' | 'width' | 'x', end: number) {
    const button = (await toggle.boundingBox())!
    const x = button.x + button.width / 2, y = button.y + button.height / 2
    const read = async () => (await moving.boundingBox())![dimension]
    const start = await read()
    const trigger = () => dimension === 'width' ? toggle.press('Enter') : page.mouse.click(x, y)
    // Sample the reversal at its first frame. A round trip to the test runner
    // can otherwise include several frames of travel in the new direction.
    const sample = (fraction: number) => moving.evaluate((el, {dimension, fraction}) => {
      for (const animation of document.getAnimations()) {
        if (fraction > 0) animation.pause()
        animation.currentTime = Number(animation.effect!.getTiming().duration) * fraction
      }
      return el.getBoundingClientRect()[dimension]
    }, {dimension, fraction})
    await trigger()
    const before = await sample(.5)
    expect((before - start) / (end - start)).toBeCloseTo(.5, 1)
    if (dimension === 'x') await page.locator('.mobile-toggle').click()
    else await trigger()
    expect(await sample(0)).toBeCloseTo(before, 0)
    await expect.poll(read).toBeCloseTo(start, 0)
  }

  const group = page.getByRole('region', {name: 'Procurement'})
  const body = group.locator('.nav-section-body')
  const disclosure = group.getByRole('button')
  const fullHeight = (await body.boundingBox())!.height
  await reverse(disclosure, body, 'height', 0)
  await disclosure.click()
  await expect.poll(async () => (await body.boundingBox())!.height).toBe(0)
  await reverse(disclosure, body, 'height', fullHeight)
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')

  const sidebar = page.locator('.sidebar')
  const rail = page.getByRole('navigation', {name: 'Workspace areas'})
  const compactWidth = (await rail.boundingBox())!.width
  const fullWidth = (await sidebar.boundingBox())!.width
  const desktopToggle = page.getByRole('separator', {name: 'Resize sidebar'})
  await reverse(desktopToggle, sidebar, 'width', compactWidth)
  await desktopToggle.press('Enter')
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(compactWidth)
  await reverse(desktopToggle, sidebar, 'width', fullWidth)
  await expect(desktopToggle).toHaveAttribute('aria-valuenow', '0')

  await page.setViewportSize({width: 390, height: 844})
  const open = page.getByRole('button', {name: 'Open navigation'})
  await open.click()
  const close = page.getByRole('button', {name: 'Close navigation'})
  const openX = await sidebar.evaluate(el => parseFloat(getComputedStyle(el).left))
  await expect.poll(async () => (await sidebar.boundingBox())!.x).toBeCloseTo(openX)
  const width = (await sidebar.boundingBox())!.width
  await reverse(close, sidebar, 'x', openX - width * 1.1)
  await expect(page.locator('.mobile-toggle')).toHaveAttribute('aria-expanded', 'true')
})

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`rapid clicks keep the final navigation state with ${motion} motion and no Web Animations API`, async ({page}) => {
    await page.emulateMedia({reducedMotion: motion})
    await page.addInitScript(() => {
      for (const method of ['getAnimations', 'animate']) {
        Object.defineProperty(Element.prototype, method, {configurable: true, value: undefined})
      }
      Object.defineProperty(window, 'CSSTransition', {configurable: true, value: undefined})
    })
    await page.goto('./dashboard.html')
    async function burst(control: Locator, state: Locator, count: number) {
      const initial = await state.getAttribute('aria-expanded') === 'true'
      const box = (await control.boundingBox())!
      for (let i = 0; i < count; i++) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await expect(state).toHaveAttribute('aria-expanded', String(i % 2 ? initial : !initial))
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
      }
    }

    const group = page.getByRole('region', {name: 'Procurement'})
    const disclosure = group.getByRole('button')
    await burst(disclosure, disclosure, 6)
    await expect(group.getByRole('link').first()).toBeVisible()
    await burst(disclosure, disclosure, 5)
    await expect(group.getByRole('link')).toHaveCount(0)
    await page.reload()
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false')

    const desktop = page.getByRole('separator', {name: 'Resize sidebar'})
    for (let i = 0; i < 5; i++) await desktop.press('Enter')
    await expect(page.locator('.nav-panel')).toBeHidden()
    for (let i = 0; i < 7; i++) await desktop.press('Enter')
    await expect(disclosure).toBeVisible()

    await page.setViewportSize({width: 390, height: 844})
    const mobile = page.locator('.mobile-toggle')
    await expect(page.locator('.sidebar')).toBeHidden()
    const close = page.getByRole('button', {name: 'Close navigation'})
    for (let i = 0; i < 5; i++) {
      await mobile.click()
      await expect(mobile).toHaveAttribute('aria-expanded', 'true')
      await expect(close).toBeInViewport()
      await close.click()
      await expect(mobile).toHaveAttribute('aria-expanded', 'false')
    }
    await expect(page.locator('.sidebar')).toBeHidden()
  })
}

async function checkMobilePageAlignment(page: Page) {
  const misaligned = await page.locator('#main-content').evaluate(main => {
    const left = main.querySelector(':scope > :not(.sr-only)')!.getBoundingClientRect().left
    const expected = left + parseFloat(getComputedStyle(main).getPropertyValue('--card-padding')) + 1
    const targets = [
      'h1:not(.sr-only)', 'h1 + p', '#catalog-title', '.buy-card h3', '.buy-panel-head h2',
      '.directory-card h2', '.guide-panel h2', '.notice-list strong',
      '.mg-metric:nth-child(odd) > div > span', '.mg-section-title h2', '.mg-section-title p',
      '.ui-approval-summary h2', '.mg-review-callout strong', '.mg-lender-title h3',
    ]
    return Array.from(main.querySelectorAll(targets.join(','))).flatMap(el => {
      if (!el.getClientRects().length) return []
      const x = el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)
      return Math.abs(x - expected) < 1 ? [] : [{text: el.textContent, x, expected}]
    })
  })
  expect(misaligned).toEqual([])
}

async function checkPillAlignment(strip: Locator) {
  const header = strip.page().locator('main header').first()
  const contentLeft = (await header.boundingBox())!.x
  const spacing = await strip.evaluate(el => {
    const {paddingTop, paddingBottom, columnGap, rowGap} = getComputedStyle(el)
    const pane = el.closest('.work-body')!
    const {left, right} = el.getBoundingClientRect()
    const start = pane.getBoundingClientRect().left + pane.clientLeft
    const {paddingLeft, paddingRight} = getComputedStyle(el)
    return [paddingTop, paddingBottom, columnGap, rowGap].map(parseFloat)
      .concat(left - parseFloat(getComputedStyle(el).marginLeft) + parseFloat(paddingLeft) - start, start + pane.clientWidth - right + parseFloat(paddingRight))
  })
  const mobile = strip.page().viewportSize()!.width <= 760
  expect(spacing.slice(0,4)).toEqual([12, 12, mobile ? 4 : 8, mobile ? 4 : 8])
  for (const inset of spacing.slice(4)) expect(inset).toBeCloseTo(mobile ? 16 : 24, 1)
  const lastPill = (await strip.getByRole('button').last().boundingBox())!
  const gap = (await header.boundingBox())!.y - lastPill.y - lastPill.height
  expect(gap).toBeCloseTo(12)
  const label = (await strip.getByRole('button').first().locator(':scope > span').boundingBox())!
  const heading = (await header.locator('h1').boundingBox())!
  if (mobile) {
    await expect(strip.getByRole('button', {pressed: true})).toBeInViewport({ratio: 1})
    expect(heading.x).toBeCloseTo(contentLeft + 13) // Compact card inset plus the frame.
  } else expect(heading.x).toBeCloseTo(label.x)
  const rowStarts = await strip.getByRole('button').evaluateAll(buttons => {
    const rows = new Map<number, number>()
    for (const button of buttons) {
      const {top} = button.getBoundingClientRect()
      if (!rows.has(top)) rows.set(top, button.firstElementChild!.getBoundingClientRect().left)
    }
    return [...rows.values()]
  })
  if (mobile) expect(rowStarts).toHaveLength(1)
  else for (const left of rowStarts) expect(Math.abs(left - heading.x)).toBeLessThanOrEqual(1)
  const offsets = await strip.getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const pill = button.getBoundingClientRect()
    const parts = Array.from(button.children, child => child.getBoundingClientRect())
    const style = getComputedStyle(button)
    const horizontal = Math.abs(parts[0].left - pill.left - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft))
    const vertical = Math.max(...parts.map(part => Math.abs((part.top + part.bottom) - (pill.top + pill.bottom)) / 2))
    const side = parts[0].left - pill.left - parseFloat(style.borderLeftWidth)
    const top = parts[0].top - pill.top - parseFloat(style.borderTopWidth)
    const ratioError = Math.abs(side - 2 * top)
    return {label: button.textContent, horizontal, vertical, ratioError}
  }))
  expect(offsets.filter(o => o.horizontal > 1 || o.vertical > 1 || o.ratioError > .5)).toEqual([])
  await checkCountSpacing(strip)
}

async function checkCountSpacing(container: Locator) {
  const counts = await container.locator('button > b').evaluateAll(slots => slots.map(slot => {
    const button = slot.parentElement!
    const style = getComputedStyle(button)
    const spacing = parseFloat(style.columnGap)
    const box = slot.getBoundingClientRect()
    const number = slot.querySelector('span')!.getBoundingClientRect()
    const label = button.querySelector(':scope > span')!.getBoundingClientRect()
    return {
      spacing,
      pill: button.closest('.view-strip') !== null,
      insets: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat),
      gap: Math.max(label.left - box.right, box.left - label.right),
      horizontal: Math.abs(number.left + number.right - box.left - box.right) / 2,
      vertical: Math.abs(number.top + number.bottom - box.top - box.bottom) / 2,
      labelOffset: Math.abs(label.top + label.bottom - box.top - box.bottom) / 2,
      fits: box.width >= box.height && box.width >= number.width,
    }
  }))
  for (const count of counts) {
    expect(count.spacing).toBe(8)
    if (!count.pill) expect(count.insets).toEqual([4, 8, 4, 8])
    const [top, right, bottom, left] = count.insets
    expect(top).toBe(bottom)
    expect(left).toBe(right)
    expect(left).toBeCloseTo(2 * top)
    expect(count.gap).toBeCloseTo(count.spacing)
    expect(count.fits).toBe(true)
    expect(count.horizontal).toBeLessThan(.5)
    expect(count.vertical).toBeLessThan(.5)
    expect(count.labelOffset).toBeLessThan(.5)
  }
}

async function checkIconFrames(page: Page) {
  const frames = page.locator(':is(.area-rail a, .rail-profile, .rail-brand, .icon-button, .notice-icon, .mg-icon, .avatar, .supplier-mark, button.supplier-star, .ui-activity-mark):visible')
  const mismatches = await frames.evaluateAll(elements => elements.filter(el => {
    const style = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const mobileFrame = window.innerWidth <= 760 && el.matches('button, .guide-link, .avatar')
    const size = parseFloat(style.getPropertyValue('--icon-button-size'))
    const glyph = parseFloat(style.getPropertyValue('--icon-size'))
    const inset = el.matches('.avatar') ? 0 : (size - glyph) / 2
    const child = el.querySelector(':scope > :is(svg, img, span)')?.getBoundingClientRect()
    return Math.abs(box.width - size) > 0.5 || Math.abs(box.height - size) > 0.5 ||
      style.borderRadius !== (mobileFrame || el.matches('button, .avatar, .rail-modules a') ? '50%' : '6px') ||
      [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].some(p => parseFloat(p) !== inset) ||
      (child && (Math.abs(child.left - box.left - (size - child.width) / 2) > 1 ||
        Math.abs(child.top - box.top - (size - child.height) / 2) > 1))
  }).map(el => el.outerHTML.slice(0, 160)))
  expect(mismatches).toEqual([])
}

async function checkPermissionRows(form: Locator) {
  if (form.page().viewportSize()!.width > 760) return
  for (const row of await form.locator('.mg-user-fields > *, .mg-permission-footer').all()) {
    await checkMobileSettingsRow(row, await row.evaluate(el => el.matches('.mg-recipient, .mg-role-field')))
  }
  for (const row of await form.locator('.mg-permission-list .setting-toggle-row').all()) {
    await checkMobileSettingsRow(row, true)
  }
}

async function checkUserGroups(form: Locator, role: string, drafting = role === 'Workspace admin') {
  const read = form.getByRole('group', {name: 'Read access'})
  const write = form.getByRole('group', {name: 'Write access'})
  if (role === 'Operations') await expect(read).toHaveCount(0)
  else await expect(read.locator('strong')).toHaveText(['View finance dashboard'])
  const models = form.getByRole('group', {name:'Model access'})
  await expect(models.locator('strong')).toHaveText(['codename model','Workspace model'])
  const draft = form.getByRole('group', {name:'Agent capabilities'}).getByRole('switch',{name:'Draft modules'})
  await expect(draft).toBeChecked({checked:drafting})
  const labels = role === 'Workspace admin'
    ? ['Request materials', 'Manage fulfillment', 'Review purchases', 'Request financing', 'Manage user access']
    : role === 'Finance' ? ['Review purchases', 'Request financing'] : ['Request materials', 'Manage fulfillment']
  await expect(write.locator('strong')).toHaveText(labels)
  await checkPermissionRows(form)
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
}

async function checkDelegationFields(delegateForm: Locator) {
  const recipient = delegateForm.getByLabel('Workspace user')
  const submitGrant = delegateForm.getByRole('button', {name: 'Delegate access'})
  const read = delegateForm.getByRole('group', {name: 'Read access'})
  const write = delegateForm.getByRole('group', {name: 'Write access'})
  const dashboard = read.getByRole('switch', {name: 'View finance dashboard'})
  const review = write.getByRole('switch', {name: 'Review purchases'})
  const request = write.getByRole('switch', {name: 'Request materials'})
  const manage = write.getByRole('switch', {name: 'Manage user access'})
  await expect(dashboard).toBeDisabled()
  await checkPermissionRows(delegateForm)
  await recipient.selectOption('ops')
  await checkPermissionRows(delegateForm)
  await expect(submitGrant).toBeDisabled()
  await expect(request).toBeChecked()
  await expect(request).toBeDisabled()
  await expect(manage).toBeEnabled()
  await expect(manage).not.toBeChecked()
  await expect(review).toBeDisabled()
  await dashboard.press('Space')
  await review.click()
  await expect(submitGrant).toBeEnabled()
  await dashboard.click()
  await expect(review).not.toBeChecked()
  await expect(review).toBeDisabled()
  await expect(submitGrant).toBeDisabled()
  await manage.click()
  await recipient.selectOption('finance')
  await expect(manage).not.toBeChecked()
  await expect(dashboard).toBeChecked()
  await expect(dashboard).toBeDisabled()
  await expect(request).toBeEnabled()
  await expect(submitGrant).toBeDisabled()
  await checkUserGroups(delegateForm, 'Workspace admin', false)
  const settings = delegateForm.page().getByRole('dialog', {name: 'Settings'})
  const fulfill = write.getByRole('switch', {name: 'Manage fulfillment'})
  await request.click()
  await fulfill.click()
  await submitGrant.click()
  const dialog = settings.getByRole('dialog', {name: 'Delegate access?'})
  await checkDialogScroll(dialog)
  await dialog.getByRole('button', {name: 'Delegate access'}).click()
  await expect(dialog).toHaveCount(0)
  const scroller = settings.page().viewportSize()!.width <= 760 ? settings.page().locator('html') : settings.locator('.settings-panel')
  await expect(scroller).toHaveCSS('overflow-y', 'auto')
  const edit = settings.getByRole('button', {name: 'Edit delegation'})
  const summaryRows = settings.locator('.settings-identity, .setting-toggle-row')
  if (settings.page().viewportSize()!.width <= 760) await expect(summaryRows).toHaveCount(5)
  for (const row of await summaryRows.all()) await checkMobileSettingsRow(row, true)
  await edit.press('Enter')
  const duration = delegateForm.getByLabel('Total duration')
  const save = delegateForm.getByRole('button', {name: 'Save changes'})
  await expect(duration).toBeFocused()
  await expect(duration).toHaveValue('8')
  await checkIconFrames(delegateForm.page())
  await expect(recipient).toHaveCount(0)
  await expect(request).toBeChecked()
  await expect(dashboard).toBeDisabled()
  await expect(save).toBeDisabled()
  await request.click()
  await fulfill.click()
  await expect(save).toBeDisabled()
  await manage.click()
  await duration.fill('0')
  await expect(save).toBeDisabled()
  await duration.fill('2')
  await delegateForm.getByLabel('Unit').selectOption('Days')
  await expect(save).toBeEnabled()
  await checkUserGroups(delegateForm, 'Workspace admin', false)
  await delegateForm.getByRole('button', {name: 'Cancel'}).click()
  await expect(edit).toBeFocused()
  await expect(settings.getByText('Request materials', {exact: true})).toBeVisible()
  await expect(settings.getByText('Manage user access', {exact: true})).toHaveCount(0)
  await settings.getByRole('button', {name: 'End delegation'}).click()
  const end = settings.getByRole('dialog', {name: 'End delegation?'})
  await end.getByRole('button', {name: 'End delegation'}).click()
  await expect(end).toHaveCount(0)
}

async function checkCorners(page: Page) {
  const failures = await page.evaluate(() => {
    const groups = [
      [matchMedia('(max-width: 760px)').matches ? '0px' : '12px', '.work-body'],
      [matchMedia('(max-width: 760px)').matches ? '0px' : '12px', '.settings-dialog[open]'],
      ['12px', 'dialog[open]:not(.settings-dialog), .account-menu'],
      ['8px', '.mg-panel, .buy-panel, .buy-card, .buy-detail-hero, .sourcing-header, .directory-card, .guide-panel, .profile-picker .persona-row, .settings-card:not(.settings-list *)'],
      ['6px', '.nav-link, .settings-search input, .buy-search, .select-control:not(.icon-select) select, .mg-user-fields input, .settings-list .settings-card, .buy-compare, .buy-tracking, .ui-approval-details'],
      ['6px', '.ui-button'],
      ['4px', '.ui-status, .ui-tag:not(.buy-form-tag)'],
      [matchMedia('(max-width: 760px)').matches ? '2px' : '4px', '.buy-card .buy-form-tag'],
      ['999px', '.view-strip button'],
      ['50%', '.icon-select select'],
    ]
    return groups.flatMap(([expected, selector]) => Array.from(document.querySelectorAll(selector)).flatMap(el => {
      if (!el.getClientRects().length) return []
      const radius = getComputedStyle(el).borderRadius
      return radius === expected ? [] : [{element: el.outerHTML.slice(0, 100), radius, expected}]
    }))
  })
  expect(failures).toEqual([])
}

async function checkSettingsAlignment(settings: Locator, selector: string) {
  const offsets = await settings.locator('.settings-content').evaluate((panel, targets) => {
    const left = (el: Element) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)
    const heading = left(panel.querySelector('h2')!)
    return Array.from(panel.querySelectorAll(targets), el => Math.abs(left(el) - heading))
  }, selector)
  expect(offsets.length).toBeGreaterThan(0)
  for (const offset of offsets) expect(offset).toBeLessThan(1)
}

async function checkMobileSettingsRow(row: Locator, allowWrap = false) {
  if (row.page().viewportSize()!.width > 760) return
  if (allowWrap) {
    await expect(row).toHaveCSS('min-height', '62px')
    expect(await row.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const content = el.firstElementChild!.getBoundingClientRect()
      return rect.height >= 62 && content.top >= rect.top + 8 && content.bottom <= rect.bottom - 8 &&
        el.scrollWidth <= el.clientWidth && Array.from(el.querySelectorAll('small')).every(text =>
          // Firefox can include a pixel of glyph overhang in scrollHeight.
          text.clientHeight > 0 && text.scrollHeight <= text.clientHeight + 1 &&
          text.scrollWidth <= text.clientWidth
        )
    })).toBe(true)
  } else {
    await expect(row).toHaveCSS('height', '62px')
  }
  await expect(row).toHaveCSS('padding-top', '8px')
  await expect(row).toHaveCSS('padding-bottom', '8px')
}

async function checkMobileUserRow(row: Locator) {
  if (row.page().viewportSize()!.width > 760) return
  const metrics = await row.evaluate(el => {
    const frame = el.getBoundingClientRect()
    const avatar = el.querySelector('.avatar')!.getBoundingClientRect()
    const style = getComputedStyle(el)
    return {
      height: frame.height,
      top: avatar.top - frame.top - parseFloat(style.borderTopWidth),
      bottom: frame.bottom - avatar.bottom - parseFloat(style.borderBottomWidth),
    }
  })
  expect(metrics).toEqual({height: 62, top: 12, bottom: 12})
}

async function checkMobileControlHeights(page: Page) {
  if (page.viewportSize()!.width > 760) return
  // Measure composite search bars at their outer border, not the inner text area.
  const controls = page.locator([
    'button:visible', '.buy-compare:visible', '.buy-search:visible', 'select:visible',
    'input:not(.buy-search input, [type=checkbox], [type=radio], [type=file]):visible',
  ].join(', '))
  const failures = await controls.evaluateAll(nodes => nodes.flatMap(el => {
    if (el.matches('button') && (!el.textContent?.trim() || el.matches('.rail-profile, .settings-content .persona-row, .mg-add-trigger, .notice-copy'))) return []
    const height = el.getBoundingClientRect().height
    return height >= 44 ? [] : [{control: el.outerHTML.slice(0, 100), height}]
  }))
  expect(failures).toEqual([])
}

async function checkControlAlignment(page: Page) {
  await checkMobileControlHeights(page)
  await checkCorners(page)
  const spacing = await page.locator('button:visible, .nav-link:visible, .preferred-filter:visible, .buy-compare:visible').evaluateAll(nodes => nodes.flatMap(el => {
    if (!el.textContent?.trim() || !el.querySelector(':scope > :is(svg:not(.account-ring), .company-logo, .checkmark:not(.persona-check), input[type=checkbox])')) return []
    const style = getComputedStyle(el)
    const {paddingLeft, paddingRight, columnGap} = style
    const regular = el.matches('.ui-button[data-size=regular]')
    const inset = regular ? style.getPropertyValue('--control-inset').trim() : columnGap
    const gap = el.matches('.ui-button') ? style.getPropertyValue('--icon-gap').trim() : columnGap
    return columnGap === gap && inset === paddingLeft && inset === paddingRight && parseFloat(columnGap) > 0
      ? [] : [{label: el.textContent, columnGap, paddingLeft, paddingRight}]
  }))
  expect(spacing).toEqual([])
  const dropdowns = await page.locator('.select-control select:visible').evaluateAll(fields => fields.flatMap(field => {
    const box = field.getBoundingClientRect()
    const arrow = field.nextElementSibling!.getBoundingClientRect()
    const offset = (arrow.top + arrow.bottom - box.top - box.bottom) / 2
    if (field.closest('.icon-select')) {
      const horizontal = (arrow.left + arrow.right - box.left - box.right) / 2
      return Math.abs(offset) <= .5 && Math.abs(horizontal) <= .5 && box.width === box.height
        ? [] : [{field: field.outerHTML.slice(0, 100), offset, horizontal}]
    }
    const style = getComputedStyle(field)
    return Math.abs(offset) <= 0.5 && style.alignItems === 'center' && style.textAlign === 'left' &&
      style.borderTopLeftRadius === '6px' && style.borderLeftWidth === '1px'
      ? [] : [{field: field.outerHTML.slice(0, 100), offset}]
  }))
  expect(dropdowns).toEqual([])
  const controls = page.locator([
    '.workspace:not(.compact) .nav-link', '.settings-nav .nav-link', '.ui-button',
    '.mg-add-trigger', '.preferred-filter', '.agent-button', '.mg-role-count',
    '.settings-back', '.buy-back', '.source-link', '.nav-disclosure',
    '.settings-list .persona-row', '.setting-toggle-row:has(.setting-switch-track)',
    '.view-strip button', '.buy-compare', '.ui-tag', '.ui-status', '.nav-link b',
  ].join(', '))
  const failures = await controls.evaluateAll(nodes => nodes.flatMap(el => {
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height) return []
    const style = getComputedStyle(el)
    const parts = Array.from(el.querySelectorAll(':scope > :not(.agent-field)'), child => child.getBoundingClientRect())
    const left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft)
    const centerY = (box.top + box.bottom + parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth)) / 2
    // Measure the rendered text when the control has no icon or label wrapper.
    const content = document.createRange()
    content.selectNodeContents(el)
    if (!parts.length) parts.push(content.getBoundingClientRect())
    const parent = el.parentElement!
    const parentStyle = getComputedStyle(parent)
    const available = parent.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight)
    const iconOnly = el.matches('.ui-button:has(> svg:only-child)') && !el.textContent?.trim()
    const centered = iconOnly || (innerWidth <= 760 && el.matches('.ui-button, .mg-add-trigger, .buy-compare')
      && box.width >= available - 1)
    const label = el.querySelector(':scope > span:not(.checkmark)')?.getBoundingClientRect() ?? parts[0]
    const horizontal = centered ? Math.abs((label.left + label.right - box.left - box.right) / 2) : Math.abs(parts[0].left - left)
    const offCenter = parts.some(part => Math.abs((part.top + part.bottom) / 2 - centerY) > 1)
    const valid = iconOnly
      ? box.width === box.height && (innerWidth > 760 || box.width >= 44) && !!el.getAttribute('aria-label')?.trim()
      : centered ? style.textAlign === 'center' : ['left', 'start'].includes(style.textAlign)
    return horizontal > 1 || offCenter || style.alignItems !== 'center' || !valid
      ? [{control: el.outerHTML.slice(0, 110), horizontal, offCenter, textAlign: style.textAlign}] : []
  }))
  expect(failures).toEqual([])
}

async function checkIconAlignment(page: Page) {
  await checkIconFrames(page)
  await checkControlAlignment(page)
  const offsets = await page.locator(
    '.icon-label:visible, .breadcrumb .crumb-separator:visible + strong, .buy-search input:visible, ' +
    '.mg-review-callout > span:visible, .notice-icon + div:visible, .mg-lender-title > div:visible'
  ).evaluateAll(labels => labels.map(label => {
    const preceding = label.previousElementSibling
    const icon = label.nextElementSibling?.matches('.checkmark, svg, input[type=checkbox]') ? label.nextElementSibling :
      preceding?.matches('svg, .checkmark') ? preceding : preceding?.querySelector('svg, .checkmark')
    if (!icon) throw new Error('Missing icon for ' + label.textContent)
    const a = icon.getBoundingClientRect(), b = label.getBoundingClientRect()
    return {text: label.textContent, offset: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2))}
  }))
  expect(offsets.filter(pair => pair.offset > 1)).toEqual([])
}

async function fits(page: Page) {
  const viewport = page.viewportSize()!
  const pane = page.locator('.work-body')
  const view = page.locator('#main-content > :not(.sr-only)').first()
  // The pane and its content move together during a sidebar transition.
  // Two separate boundingBox calls can straddle different animation frames.
  const {bounds, content, chart, width} = await view.evaluate(el => {
    const rect = (node: Element) => {
      const {x,y,width,height} = node.getBoundingClientRect()
      return {x,y,width,height}
    }
    return {
      bounds:rect(el.closest('.work-body')!), content:rect(el),
      chart:el.classList.contains('org-chart'), width:document.documentElement.scrollWidth,
    }
  })
  expect(width).toBeLessThanOrEqual(viewport.width)
  expect(content.width).toBeGreaterThan(0)
  const mobile = viewport.width <= 760
  if (!mobile) expect(bounds.y).toBeGreaterThan(0)
  // The canvas fills the pane. Its floating controls retain the page insets.
  const pageInset = mobile ? 16 : 24
  const inset = chart ? 0 : pageInset
  if (chart) {
    const fit = (await view.getByRole('button', {name:'Fit to screen'}).boundingBox())!
    expect(content.x + content.width - fit.x - fit.width).toBeCloseTo(pageInset)
    expect(content.y + content.height - fit.y - fit.height).toBeCloseTo(pageInset)
    if (!mobile) {
      const search = (await view.getByRole('combobox').boundingBox())!
      expect(search.x - content.x).toBeCloseTo(pageInset)
      expect(search.y - content.y).toBeCloseTo(pageInset)
    }
  }
  expect(content.x - bounds.x - (mobile ? 0 : 1)).toBeCloseTo(inset)
  expect(bounds.x + bounds.width - content.x - content.width - (mobile ? 0 : 1)).toBeCloseTo(inset)
  if (viewport.width > 760) {
    const compact = await page.locator('.rail-modules').isVisible()
    const firstModule = (await page.locator(compact ? '.rail-modules a' : '.nav-group').first().boundingBox())!
    const account = (await page.locator('.rail-profile').boundingBox())!
    const reference = compact ? (await page.locator('.topbar-controls').boundingBox())! : bounds
    expect(firstModule.y).toBeCloseTo(reference.y)
    if (!compact) {
      const heading = (await page.locator('.nav-panel .nav-link > span').first().boundingBox())!
      const title = (await page.locator('.breadcrumb strong span, .chat-title[aria-pressed=true] span').boundingBox())!
      expect(heading.y + heading.height / 2).toBeCloseTo(title.y + title.height / 2, 0)
    }
    const accountInset = viewport.height - account.y - account.height
    expect(accountInset).toBeGreaterThan(0)
    expect(account.y - (bounds.y + bounds.height)).toBeCloseTo(accountInset)
  } else {
    // A filtered list can still be resizing. Compare all vertical edges in one frame.
    const frame = await pane.evaluate(el => {
      const body = el.getBoundingClientRect()
      const main = el.querySelector(':scope > .primary-scroll')!
      return {
        top: body.top + window.scrollY, header: el.querySelector('.topbar')!.getBoundingClientRect().top,
        height: body.height, documentHeight: document.documentElement.scrollHeight,
        gap: body.bottom - main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).marginBottom),
      }
    })
    expect(frame.top).toBeCloseTo(0)
    expect(frame.header).toBeCloseTo(0)
    expect(frame.gap).toBeCloseTo(0)
    expect(frame.height).toBeGreaterThanOrEqual(viewport.height)
    expect(Math.round(frame.height)).toBe(frame.documentHeight)
  }
  expect(await pane.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
}

async function checkControlCursors(page: Page) {
  const controls = page.locator('button, select, svg, a:has(svg), .buy-order-row, input[type=checkbox], [role=switch]')
  const mismatches = await controls.evaluateAll(nodes => nodes
    .filter(node => node.getClientRects().length && getComputedStyle(node).cursor !== 'default')
    .map(node => node.outerHTML.slice(0, 120)))
  expect(mismatches).toEqual([])
}

async function checkScrollInset(scroll: Locator) {
  const inset = await scroll.evaluate(el => {
    const frame = el.closest('dialog')!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return Math.min(box.top - frame.top, frame.bottom - box.bottom)
  })
  expect(inset).toBeGreaterThanOrEqual(10)
}

async function checkDialogScroll(dialog: Locator) {
  const mobile = dialog.page().viewportSize()!.width <= 760
  const scroll = dialog.locator('.overlay-scroll')
  await expect(scroll).toHaveCSS('overflow-y', 'auto')
  await expect(scroll).toHaveCSS('overscroll-behavior-y', mobile ? 'none' : 'contain')
  const parentOverflow = await dialog.evaluate((el, mobile) =>
    getComputedStyle(mobile ? document.documentElement : el.closest('.primary-scroll')!).overflowY, mobile)
  expect(parentOverflow).toBe(mobile ? 'hidden' : 'auto')
}

async function checkDialog(page: Page, title: string, theme: 'light' | 'dark') {
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await checkScrollInset(dialog.locator('.overlay-scroll'))
  await checkDialogScroll(dialog)
  if (page.viewportSize()!.width <= 760 && title === 'Request financing') {
    await expect(dialog.getByLabel('Amount (USD)')).toHaveCSS('height', '44px')
    expect((await dialog.getByLabel('Purpose').boundingBox())!.height).toBeGreaterThan(32)
  }
  if (theme === 'light') {
    for (const field of await dialog.locator('input[placeholder], textarea[placeholder]').all()) {
      const ink = await field.evaluate(el => getComputedStyle(el, '::placeholder').color)
      expect(contrast(ink, (await colors(field)).fill)).toBeGreaterThanOrEqual(4.5)
    }
  }
  await checkCorners(page)
  const close = dialog.getByRole('button', {name: 'Close dialog'})
  const restingClose = await colors(close)
  await close.hover()
  expect(await colors(close)).toEqual(page.viewportSize()!.width <= 760 ? restingClose : controlHover[theme])
  await checkControlCursors(page)
  await checkIconFrames(page)
  const bounds = await dialog.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  await page.mouse.click(2, 2)
  if (title !== 'Request financing') {
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
  }
  await expect(dialog).toBeHidden()
  await expect(page.locator(page.viewportSize()!.width <= 760 ? 'html' : '.work-body > .primary-scroll')).toHaveCSS('overflow-y', 'auto')
}

test('request delegation marks only sourcing, quotes, suppliers and Profile', async ({page}) => {
  await page.goto('./dashboard.html')
  const settings = page.getByRole('dialog', {name: 'Settings'})
  const tab = (name: string) => settings.getByRole('button', {name, exact: true})
  await switchUser(page, 'Kevin McCarthy')
  await expect(settings).toHaveCount(0)
  await openSettings(page)
  await tab('Delegate').click()
  await settings.getByLabel('Workspace user').selectOption('finance')
  await settings.getByRole('switch', {name: 'Request materials'}).click()
  await tab('Delegate access').click()
  const confirm = settings.getByRole('dialog', {name: 'Delegate access?'})
  await confirm.getByRole('button', {name: 'Delegate access'}).click()
  await expect(confirm).toHaveCount(0)
  await expect(settings.locator('.delegated-notice')).toHaveCount(0)
  await tab('Close settings').click()
  await switchUser(page, 'Kyle McCarthy')
  await expect(settings).toHaveCount(0)

  const label = page.locator('.delegated-label')
  for (const path of ['finance', 'approvals', 'orders', 'orders/REQ-1042', 'inbox', 'guide', 'catalog', 'catalog/al-plate', 'suppliers']) {
    await page.goto('./dashboard.html#' + path)
    const delegated = path.startsWith('catalog') || path === 'suppliers'
    await expect(label).toHaveCount(delegated ? 1 : 0)
  }
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({colorScheme: theme})
    for (const layout of layouts) {
      await page.setViewportSize({width: layout.width, height: layout.height})
      if (layout.name === 'compact sidebar') await page.getByRole('separator', {name: 'Resize sidebar'}).press('Enter')
      await expect(label).toBeInViewport()
      // The compact toggle can close the inbox while the viewport is still resizing.
      await expect.poll(() => page.locator('.work-body').evaluate(el => el.getAnimations().length)).toBe(0)
      expect(await page.locator('.breadcrumb strong span').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await page.locator('.topbar').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await page.setViewportSize({width: 1440, height: 920})
    await page.getByRole('separator', {name: 'Resize sidebar'}).press('Enter')
  }
  await openSettings(page)
  for (const name of ['General', 'Appearance', 'Profile', 'Security & access']) {
    await tab(name).click()
    await expect(page.getByText('Delegated access', {exact: true})).toHaveCount(name === 'Profile' ? 1 : 0)
  }
  await tab('Close settings').click()
  await expect(label).toBeVisible()
})

test('tooltips wait briefly and cancel when the pointer moves away', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.clock.install({time: new Date('2026-01-01T12:00:00Z')})
  await page.goto('./dashboard.html')
  const guide = page.locator('.guide-link')
  const tip = page.getByRole('tooltip')
  await expect(guide).toBeVisible()
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
  await guide.hover()
  await page.clock.runFor(250)
  await expect(tip).toHaveCount(0)
  await page.mouse.move(0, 0)
  await page.clock.runFor(500)
  await expect(tip).toHaveCount(0)
  await guide.hover()
  await page.clock.runFor(400)
  await expect(tip).toHaveText('Demo guide')
})

test('profile edits preview locally, persist after saving and can be cleared', async ({page, browserName}) => {
  await page.goto('./dashboard.html')
  const dialog = page.getByRole('dialog', {name: 'Settings'})
  const openProfile = async () => {
    await openSettings(page)
    await dialog.getByRole('button', {name: 'Profile', exact: true}).click()
  }
  await openProfile()
  const upload = dialog.locator('input[type=file]')
  const picker = dialog.getByRole('button', {name: 'Upload photo'})
  const icon = picker.locator('svg')
  const phone = dialog.getByLabel('Phone number')
  const save = dialog.getByRole('button', {name: 'Save changes'})
  const avatar = page.locator('.rail-profile img')
  await expect(picker).toHaveText('AM')
  await expect(icon).toHaveCSS('opacity', '0')
  await picker.locator('.avatar').hover()
  await expect(icon).toHaveCSS('opacity', '1')
  await page.mouse.move(0, 0)
  await expect(icon).toHaveCSS('opacity', '0')
  await upload.setInputFiles({name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid')})
  await expect(dialog.getByRole('alert')).toContainText('could not be opened')
  await expect(save).toBeDisabled()

  await upload.dispatchEvent('cancel', {bubbles:true})
  await expect(dialog).toBeVisible()
  const png = await dialog.locator('.settings-close').screenshot()
  await phone.focus()
  await page.keyboard.press('Shift+' + tabToNextControl(browserName))
  await expect(picker).toBeFocused()
  await expect(picker).toHaveCSS('outline-style', 'solid')
  await expect(icon).toHaveCSS('opacity', '1')
  const chooser = page.waitForEvent('filechooser')
  await picker.press('Enter')
  await (await chooser).setFiles({name: 'sample.png', mimeType: 'image/png', buffer: png})
  await expect(dialog.getByRole('button', {name: 'Change photo'}).locator('img')).toBeVisible()
  await expect(save).toBeEnabled()
  await expect(avatar).toHaveCount(0)
  await phone.fill('123')
  await expect(save).toBeDisabled()
  await expect(phone).toHaveAccessibleDescription('Please enter a valid phone number.')
  await phone.press('Enter')
  await expect(avatar).toHaveCount(0)
  await phone.fill('(513) 555-0123')
  await expect(phone).toHaveValue('513 555 0123')
  await save.click()
  await expect(dialog.getByText('Changes saved')).toBeVisible()
  await expect(save).toBeDisabled()
  await page.reload()
  await expect(avatar).toHaveJSProperty('naturalWidth', 192)
  await expect(avatar).toHaveJSProperty('naturalHeight', 192)
  await openProfile()
  await expect(phone).toHaveValue('513 555 0123')
  await dialog.getByRole('button', {name: 'Remove photo'}).click()
  await phone.clear()
  await expect(phone).toHaveValue('')
  await save.click()
  await expect(dialog.getByText('Changes saved')).toBeVisible()
  await expect(page.locator('.rail-profile')).toHaveText('AM')
})

async function paste(input: Locator, text: string, names: string[] = []) {
  await input.evaluate((el, {text,names}) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    data.setData('text/html', '<b>Rich clipboard content</b>')
    for (const name of names) data.items.add(new File(['private-file-contents'], name, {type:'image/png'}))
    // Firefox ignores the clipboardData initializer on synthetic paste events.
    const paste = new Event('paste', {bubbles:true, cancelable:true})
    Object.defineProperty(paste,'clipboardData',{value:data})
    el.dispatchEvent(paste)
  }, {text,names})
}

test('profile phone mask keeps the caret with the edited digit and rejects invalid saves', async ({page}) => {
  await page.emulateMedia({colorScheme:'dark', reducedMotion:'reduce'})
  await page.addInitScript(() => {
    sessionStorage.setItem('forgeworks.session.user.v1', 'finance')
    localStorage.setItem('codename.navigation.v1.finance.sidebar.compact', 'compact')
    localStorage.setItem('codename.density.v1.demo/finance', 'Compact')
  })
  await page.goto('./dashboard.html')
  await openSettings(page)
  const dialog = page.getByRole('dialog', {name: 'Settings'})
  await dialog.getByRole('button', {name: 'Profile', exact: true}).click()
  const phone = dialog.getByLabel('Phone number')
  const save = dialog.getByRole('button', {name: 'Save changes'})
  const select = (start: number, end = start) => phone.evaluate((field: HTMLInputElement, [a,b]) =>
    field.setSelectionRange(a,b), [start,end])
  await expect(phone).toHaveAttribute('inputmode', 'numeric')
  await expect(phone).toHaveAttribute('placeholder', '--- --- ----')
  await phone.pressSequentially('5x1-3a4')
  await expect(phone).toHaveValue('513 4')
  await expect(dialog.locator('.profile-phone span')).toHaveText('-- ----')
  await expect(save).toBeDisabled()
  await phone.pressSequentially('560123')
  await expect(phone).toHaveValue('513 456 0123')
  await expect(save).toBeEnabled()
  await select(4)
  await phone.press('Backspace')
  await expect(phone).toHaveValue('514 560 123')
  await expect(phone).toHaveJSProperty('selectionStart', 2)
  await phone.press('3')
  await expect(phone).toHaveValue('513 456 0123')
  await select(7)
  await phone.press('Delete')
  await expect(phone).toHaveValue('513 456 123')
  await expect(phone).toHaveJSProperty('selectionStart', 7)
  await select(2, 6)
  await paste(phone, '7-89')
  await expect(phone).toHaveValue('517 896 123')
  await expect(phone).toHaveJSProperty('selectionStart', 6)
  await select(0, 11)
  await paste(phone, '000 000 0000')
  await expect(phone).toHaveAttribute('aria-invalid', 'true')
  await expect(phone).toHaveAccessibleDescription('Please enter a valid phone number.')
  await expect(save).toBeDisabled()
  await select(0, 12)
  await paste(phone, '+1 (513) 555-0123')
  await expect(phone).toHaveValue('513 555 0123')
  await expect(phone).toHaveAttribute('aria-invalid', 'false')
  await phone.pressSequentially('47z')
  await expect(phone).toHaveValue('513 555 0123')
  await expect(save).toBeEnabled()
})

for (const mobile of [false, true]) {
  test(`selecting a quote sort closes the picker on the first ${mobile ? 'touch' : 'mouse'} frame`, async ({browser}) => {
    const page = await browser.newPage({hasTouch: mobile, isMobile:mobile && browser.browserType().name() !== 'firefox', reducedMotion: 'no-preference',
      viewport: {width: mobile ? 390 : 1440, height: 900}})
    try {
      await page.goto('./dashboard.html#catalog/al-plate')
      const sort = page.getByLabel('Sort by')
      if (!await hasPicker(page)) {
        await sort.selectOption('lead')
        await expect(sort).toHaveValue('lead')
        return
      }
      await sort.evaluate(el => el.addEventListener('change', () => requestAnimationFrame(() => {
        el.setAttribute('data-first-frame', getComputedStyle(el, '::picker(select)').display)
      }), {once: true}))
      const action = mobile ? 'tap' : 'click'
      await sort[action]()
      await sort.locator('option[value="lead"]')[action]()
      await expect(sort).toHaveValue('lead')
      await expect(sort).toHaveAttribute('data-first-frame', 'none')
    } finally { await page.close() }
  })
}

for (const mobile of [false,true]) {
  test.describe((mobile ? 'Mobile' : 'Desktop') + ' material results', () => {
    test.use({hasTouch:mobile, viewport:{width:mobile ? 390 : 1280,height:900}})
    test('material filters show cards only in their final grid positions', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference',colorScheme:mobile ? 'dark' : 'light'})
      await page.goto('./dashboard.html#catalog')
      const grid = page.locator('.buy-grid')
      const cards = grid.locator('.buy-card')
      const search = page.getByLabel('Search materials')
      const family = (name:string) => page.getByRole('navigation',{name:'Material family'}).getByRole('button',{name,exact:true})
      const choose = (name:string) => mobile ? family(name).tap() : family(name).click()
      const check = async (count:number) => {
        await expect(cards).toHaveCount(count)
        await expect(cards.first()).toBeVisible()
        expect(await grid.evaluate(el => [el,...el.children].flatMap(node => node.getAnimations()))).toHaveLength(0)
      }
      await expect(cards).toHaveCount(6)
      await page.addStyleTag({content:'.workspace { --reorder-duration-ms:10000; --nav-duration-ms:10000; }'})
      await choose('Carbon steel')
      await check(4)
      await search.fill('angle')
      await check(1)
      await expect(cards.locator('h3')).toHaveText('Structural steel angle')
      await search.fill('absent')
      await expect(page.getByText('No matching materials')).toBeVisible()
      await page.getByRole('button',{name:'Clear filters'}).press('Enter')
      await check(6)
      if (!mobile) {
        // Replace the results while the desktop grid is changing columns.
        const bell = page.locator('.bell-button')
        await bell.click()
        await page.evaluate(() => {
          for (const item of document.getAnimations()) {
            const duration = Number(item.effect?.getTiming().duration)
            if (duration !== 10000) continue
            item.pause()
            item.currentTime = duration / 2
          }
        })
        await search.fill('plate')
        await expect(grid).toHaveCSS('visibility','hidden')
        await bell.click()
        await search.fill('tube')
        await expect(grid).toHaveCSS('visibility','hidden')
        await page.evaluate(() => {
          for (const item of document.getAnimations()) if (item.effect?.getTiming().iterations !== Infinity) item.finish()
        })
        await check(1)
        await expect(cards.locator('h3')).toHaveText('Stainless square tube')
        await search.fill('')
      }
      await page.emulateMedia({reducedMotion:'reduce'})
      await choose('Aluminum')
      await check(1)
    })
  })
}

test('Procurement adapts to the space beside desktop notifications', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.addInitScript(() => localStorage.setItem('codename.navigation.v1.ops.sidebar.compact', 'full'))
  await page.goto('./dashboard.html#catalog')
  const columns = (selector: string) => page.locator(selector).first().evaluate(el =>
    getComputedStyle(el).gridTemplateColumns.split(' ').length)
  await page.locator('.bell-button').click()
  expect(await columns('.buy-grid')).toBe(2)
  await page.locator('.sidebar-resizer').press('Enter')
  expect(await columns('.buy-grid')).toBe(3)
  await page.locator('.sidebar-resizer').press('Enter')
  await page.setViewportSize({width: 1084, height: 850})
  await expect(page.locator('.sidebar-resizer')).toHaveAttribute('aria-valuenow', '0')
  await page.setViewportSize({width: 1085, height: 850})
  await expect(page.locator('.sidebar-resizer')).toHaveAttribute('aria-valuenow', '100')
  expect(await columns('.buy-grid')).toBe(1)
  for (const [route, selector, count] of [
    ['catalog/al-plate', '.buy-quote', 3], ['suppliers', '.directory-grid', 1],
    ['orders', '.buy-order-row', 2], ['orders/REQ-1041', '.buy-detail-columns', 1],
  ] as const) {
    await page.goto('./dashboard.html#' + route)
    expect(await columns(selector)).toBe(count)
    await expect(page.locator('.bell-button')).toHaveAttribute('aria-expanded', 'true')
    expect(await page.locator('#main-content').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})

for (const width of [390, 1280]) for (const colorScheme of ['light', 'dark'] as const) {
  test('text caret follows typing, selection and wrapped notes at ' + width + 'px in ' + colorScheme, async ({page}) => {
    const ink = colorScheme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'
    await page.setViewportSize({width, height: 844})
    await page.emulateMedia({reducedMotion: 'reduce', colorScheme})
    await page.goto('./dashboard.html#catalog')
    const search = page.locator('.buy-search input')
    await checkFieldFocus(search, page.locator('.buy-search'))
    const native = await page.evaluate(() => !CSS.supports('selector(:has(*))') || typeof ResizeObserver === 'undefined')
    async function checkPlaceholder(field: Locator) {
      const empty = () => field.evaluate(el => el.matches(':placeholder-shown'))
      await field.focus()
      await expect.poll(empty).toBe(true)
      await field.pressSequentially('a')
      await expect.poll(empty).toBe(false)
      await field.press('Backspace')
      await expect.poll(empty).toBe(true)
      if (native) return
      await expect.poll(() => field.evaluate(el => {
        const style = getComputedStyle(el)
        const caret = getComputedStyle(el.parentElement!, '::after')
        const start = (el as HTMLElement).offsetLeft + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)
        return [caret.width, caret.backgroundColor, caret.zIndex, caret.pointerEvents, Math.round(parseFloat(caret.left) - start)]
      })).toEqual(['2px', ink, '1', 'none', 0])
    }
    await checkPlaceholder(search)
    await search.fill('Steel')
    if (native) await expect(search).toHaveCSS('caret-color', ink)
    else {
      const x = () => search.evaluate(el => {
        // Measure relative to the text start, including the leading search icon.
        const style = getComputedStyle(el)
        const start = (el as HTMLElement).offsetLeft + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)
        return parseFloat(getComputedStyle(el.parentElement!, '::after').left) - start
      })
      await expect.poll(x).toBeGreaterThan(25)
      await search.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home')
      await expect.poll(async () => Math.abs(await x())).toBeLessThan(1)
      await search.press('Shift+ArrowRight')
      await expect(search).not.toHaveAttribute('data-caret')
    }
    await page.goto('./dashboard.html#catalog/al-plate')
    const quantity = page.getByRole('spinbutton')
    await checkFieldFocus(quantity)
    await expect(quantity).toHaveCSS('caret-color', ink)
    await page.getByRole('button', {name: 'Request purchase'}).first().click()
    const note = page.getByRole('textbox', {name: 'Request note (optional)'})
    await checkFieldFocus(note)
    await checkPlaceholder(note)
    await note.fill('Please deliver to the receiving dock on the north side of the building. '.repeat(4))
    // fill() can leave a textarea at the first line in Firefox and WebKit.
    await note.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await note.pressSequentially('.')
    if (native) await expect(note).toHaveCSS('caret-color', ink)
    else {
      await expect.poll(() => note.evaluate(el => {
        const caret = getComputedStyle(el.parentElement!, '::after')
        const y = parseFloat(caret.top) - (el as HTMLElement).offsetTop
        return caret.width === '2px' && el.scrollTop > 0 && y > 0 && y < el.clientHeight
      })).toBe(true)
    }
  })
}

test('Agent shows a new draft with an empty keyboard-accessible history', async ({page}) => {
  await useAgent(page)
  await page.goto('./dashboard.html#orders')
  await page.getByRole('link', {name:'Agent', exact:true}).click()
  const active = page.locator('.chat-title[aria-pressed=true]')
  const history = page.getByRole('menu', {name:'Chat history'})
  await active.press('ArrowDown')
  await expect(history).toHaveText('No chat history')
  await expect(history.getByRole('menuitem')).toHaveCount(0)
  await expect(history.locator('hr')).toHaveCount(0)
  await expect(page.getByRole('searchbox', {name:'Chat history'})).toHaveCount(0)
  await expect(history).toBeFocused()
  await expect(history).toHaveCSS('outline-style','none')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await expect(page.locator('.chat-history-trigger')).toBeFocused()
  await active.click()
  await page.locator('#main-content').click()
  await expect(history).toBeHidden()
  await page.mouse.move(0,0)
  const draft = page.locator('.chat-new')
  const idle = await draft.evaluate(el => getComputedStyle(el).backgroundColor)
  await active.hover()
  await expect(draft).not.toHaveCSS('background-color', idle)
  await expect(draft).toHaveCSS('border-radius','999px')
  await expect(page.locator('.chat-close')).toHaveCount(0)
  await active.press('Delete')
  await expect(active).toHaveText('New chat')
  await expect(page).toHaveURL(/#agent$/)
})

for (const mobile of [false, true]) {
  test.describe((mobile ? 'Mobile' : 'Desktop') + ' Agent models', () => {
    test.use({hasTouch:mobile, viewport:mobile ? {width:320, height:760} : {width:1280, height:820}})
    const click = (item: Locator) => mobile ? item.tap() : item.click()
    async function showDrawer(page: Page) {
      if (!mobile) return
      const drawer = page.locator('.mobile-toggle')
      await expect(drawer).toBeVisible()
      if (await drawer.getAttribute('aria-expanded') === 'false') await drawer.tap()
    }
    async function settingsFor(page: Page, name: string) {
      await showDrawer(page)
      await openSettings(page)
      const dialog = page.getByRole('dialog', {name:'Settings'})
      const button = (name: string) => dialog.getByRole('button', {name, exact:true})
      await click(button(name))
      return {dialog, button}
    }

    const submissions = (dialog:Locator) => dialog.getByRole('region',{name:'History'})

    test('skills are personal, editable, searchable in settings and survive reload', async ({page, context}) => {
      await useAgent(page)
      await page.emulateMedia({colorScheme:'dark'})
      await page.goto('./dashboard.html#agent')
      const {dialog, button} = await settingsFor(page, 'Skills')
      const empty = dialog.getByText('Add skill', {exact:true})
      await expect(dialog.locator('.agent-skills h3')).toHaveText(['Personal', 'Workspace', 'History'])
      await expect(submissions(dialog)).toContainText('No reviewed skills yet')
      await expect(dialog.getByRole('region', {name:'Workspace'}).getByRole('button', {name:'Feedback'})).toBeVisible()
      await expect(dialog.getByRole('region', {name:'Personal'}).getByText('Feedback')).toHaveCount(0)
      const name = dialog.getByLabel('Skill name')
      const instructions = dialog.getByLabel('Instructions', {exact:true})
      await expect(empty).toBeVisible()
      await click(button('Add skill'))
      await expect(name).toBeFocused()
      await expect(name).toHaveCSS('font-size', mobile ? '20px' : '24px')
      await checkPillPadding(dialog.locator('.skill-editor .ui-button'))
      await name.fill('Discard')
      const backToSkills = button('Back to Skills')
      await expect(backToSkills).toHaveAccessibleDescription('Skills › Add skill')
      await expect(backToSkills.locator('.icon-label > span')).toHaveText(['Skills', 'Add skill'])
      await click(backToSkills)
      await expect(empty).toBeVisible()
      await click(button('Add skill'))
      await expect(name).toHaveValue('')
      await name.fill('Late orders')
      await instructions.fill(' ')
      await click(button('Create'))
      await expect(dialog.getByRole('alert')).toContainText('instructions')
      await instructions.fill('List late orders.\nGroup by supplier.')
      await click(button('Create'))
      await expect(button('Late orders')).toBeVisible()
      await click(button('Add skill'))
      await name.fill(' Ｌate   orders ')
      await instructions.fill('Duplicate')
      await click(button('Create'))
      await expect(dialog.getByRole('alert')).toContainText('already')
      await click(button('Cancel'))
      await page.reload()
      await settingsFor(page, 'Skills')
      await expect(dialog.getByText(/List late orders/)).toHaveCount(0)
      await click(button('Late orders'))
      await expect(dialog.getByRole('form', {name:'Edit skill'})).toBeVisible()
      await expect(name).toHaveValue('Late orders')
      await expect(instructions).toHaveValue('List late orders.\nGroup by supplier.')
      await name.fill('Supplier summary')
      await instructions.fill('Summarize orders by supplier.')
      await click(button('Save'))
      await expect(button('Supplier summary')).toBeFocused()
      await expect(button('Supplier summary')).toHaveCSS('outline-style','none')
      await expect(dialog.getByText('Summarize orders by supplier.')).toHaveCount(0)

      const kyle = await context.newPage()
      await kyle.emulateMedia({colorScheme:'light'})
      await kyle.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'finance'))
      await kyle.goto('./dashboard.html#agent')
      const other = await settingsFor(kyle, 'Skills')
      await expect(other.dialog.getByText('Add skill', {exact:true})).toBeVisible()
      await expect(other.button('Feedback')).toBeVisible()
      await expect(other.button('Supplier summary')).toHaveCount(0)
      await kyle.close()

      await click(button('Supplier summary'))
      await expect(instructions).toHaveValue('Summarize orders by supplier.')
      const confirm = page.getByRole('dialog', {name:'Delete skill?'})
      await click(button('Delete'))
      await click(confirm.getByRole('button', {name:'Cancel'}))
      await expect(confirm).toHaveCount(0)
      await expect(name).toHaveValue('Supplier summary')
      await click(button('Delete'))
      await click(confirm.getByRole('button', {name:'Delete skill'}))
      await expect(empty).toBeVisible()
      if (mobile) await click(button('Back to Settings'))
      const search = dialog.getByRole('searchbox')
      await search.fill('personal skills')
      await search.press('Enter')
      await expect(empty).toBeVisible()
      if (mobile) await click(button('Back to Settings'))
      await search.fill('feedback')
      await search.press('Enter')
      await expect(button('Feedback')).toBeVisible()
    })

    test('workspace skills open read-only below personal skills and appear alongside Feedback', async ({page}) => {
      const seed = agentSeed()
      seed.skills = [{id:'mine', userId:'ops', name:'Shift handoff', instructions:'List pending items.'}]
      seed.workspaceSkills = [{id:'summary', name:'Weekly summary', description:'Use /Weekly summary to review this week.'}]
      await page.addInitScript(state => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(state)), seed)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content').getByLabel('Message Agent')
      await input.fill('/')
      const options = page.getByRole('listbox', {name:'Skills'}).getByRole('option')
      await expect(options).toContainText(['Shift handoff', 'Feedback', 'Weekly summary'])
      await expect(options.last()).toHaveAttribute('data-skill-id','summary')
      await expect(options.locator('small')).toHaveText(['Personal', 'Workspace', 'Workspace'])
      await input.press('ArrowUp')
      const manage = page.getByRole('button', {name:'Go to skills'})
      await expect(input).toHaveAttribute('aria-activedescendant', (await manage.getAttribute('id'))!)
      await expect(manage).toHaveAttribute('data-active','true')
      await expect(page.locator('.skill-preview')).toHaveCount(0)
      await input.press('ArrowUp')
      await expect(options.last()).toHaveAttribute('aria-selected', 'true')
      if (mobile) await expect(page.locator('.skill-preview')).toHaveCount(0)
      else await expect(page.locator('.skill-preview')).toContainText('review this week')
      await input.press('Tab')
      const tag = input.locator('[data-skill-id="summary"]')
      await expect(tag).toHaveText('Weekly summary')
      await expect(tag.locator('svg.lucide-box')).toBeVisible()
      await page.keyboard.type('/')
      await click(page.getByRole('button', {name:'Go to skills'}))
      const dialog = page.getByRole('dialog', {name:'Settings'})
      const personal = dialog.getByRole('region', {name:'Personal'})
      const shared = dialog.getByRole('region', {name:'Workspace'})
      const savedRow = personal.getByRole('button', {name:'Shift handoff'})
      await expect(savedRow).toBeVisible()
      await expect(savedRow).toHaveAccessibleDescription('Creation date unavailable')
      const savedBox = (await savedRow.boundingBox())!
      const addBox = (await personal.getByRole('button', {name:'Add skill'}).boundingBox())!
      expect(addBox.y).toBeCloseTo(savedBox.y + savedBox.height, 0)
      expect((await shared.boundingBox())!.y).toBeGreaterThan((await personal.boundingBox())!.y)
      const row = shared.getByRole('button', {name:'Weekly summary'})
      await expect(row).toHaveAttribute('data-skill-id','summary')
      await click(row)
      await expect(dialog.getByRole('heading', {name:'Weekly summary'})).toBeVisible()
      await expect(dialog.getByText(seed.workspaceSkills[0].description)).toBeVisible()
      await expect(dialog.locator('.skill-editor, .settings-panel :is(textarea, input)')).toHaveCount(0)
      await click(dialog.getByRole('button', {name:'Back to Skills'}))
      await expect(row).toBeFocused()
    })

    async function previewSkill(pill:Locator, scope:string, name:string, description:string) {
      const page = pill.page()
      const preview = page.locator('.skill-tooltip')
      const touch = {pointerType:'touch',isPrimary:true,pointerId:1}
      await expect(pill).toBeEnabled()
      if (mobile) await pill.dispatchEvent('pointerdown',touch)
      else await pill.hover()
      await expect(preview).toContainText(scope)
      await expect(preview.locator('strong')).toHaveText(name)
      await expect(preview.locator('strong > svg.lucide-box:first-child')).toBeVisible()
      await expect(preview.locator('p')).toHaveText(description)
      if (mobile) {
        await pill.dispatchEvent('pointerup',touch)
        await pill.dispatchEvent('click',{detail:1})
        await expect(page.getByRole('dialog',{name:'Settings'})).toHaveCount(0)
      }
    }

    test('skill actions submit a private copy for admin review and publication', async ({page, context}) => {
      const seed = agentSeed()
      const now = Date.parse('2026-12-15T12:00:00Z')
      await page.clock.install({time:now})
      const hoursAgo = [35 * 24, 141, 8 * 24]
      seed.skills = ['Start', 'Shift review', 'End'].map((name,i) => ({
        id:name, userId:'ops', name, instructions:'Check delays.',
        createdAt:new Date(now - hoursAgo[i] * 3600000).toISOString(),
      }))
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), seed)
      await page.goto('./dashboard.html#agent')
      const {dialog, button} = await settingsFor(page, 'Skills')
      await expect(dialog.getByText('Promotion candidates')).toHaveCount(0)
      await expect(dialog.getByRole('region', {name:'Workspace'}).getByText('Add skill')).toHaveCount(0)
      const personal = dialog.getByRole('region',{name:'Personal'})
      const row = personal.locator('.skill-row').filter({hasText:'Shift review'})
      const actions = row.getByRole('button', {name:'Skill actions'})
      await expect(personal.locator('time')).toHaveText(['Created 1 month ago','Created 5 days ago','Created 1 week ago'])
      await expect(button('Shift review').locator('svg')).toHaveCount(0)
      const dividerColors = () => row.evaluate(el => [el, el.nextElementSibling!].map(node => getComputedStyle(node, '::before').borderTopColor))
      if (!mobile) {
        await page.mouse.move(0, 0)
        await expect(actions).toHaveCSS('opacity','0')
        const resting = await dividerColors()
        await row.hover()
        expect(await dividerColors()).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'])
        await page.mouse.move(0, 0)
        expect(await dividerColors()).toEqual(resting)
        await row.hover()
      }
      await expect(actions).toHaveCSS('opacity','1')
      await click(actions)
      const menu = dialog.getByRole('menu', {name:'Skill actions'})
      await expect(menu.getByRole('menuitem', {name:'Copy to team'})).toBeDisabled()
      const trigger = (await actions.boundingBox())!
      const popup = (await menu.boundingBox())!
      expect(popup.y).toBeCloseTo(trigger.y + trigger.height + 4)
      expect(popup.x).toBeCloseTo(Math.min(trigger.x, page.viewportSize()!.width - 8 - popup.width))
      expect(popup.x).toBeGreaterThanOrEqual(8)
      await expect(menu.getByRole('menuitem', {name:'Edit'})).toBeFocused()
      await page.keyboard.press('ArrowUp')
      await expect(menu.getByRole('menuitem', {name:'Delete'})).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(actions).toBeFocused()
      await click(actions)
      await click(menu.getByRole('menuitem', {name:'Delete'}))
      const deletion = page.getByRole('dialog', {name:'Delete skill?'})
      await click(deletion.getByRole('button', {name:'Cancel'}))
      await expect(deletion).toHaveCount(0)
      await click(actions)
      await click(menu.getByRole('menuitem', {name:'Promote to workspace'}))
      await click(page.getByRole('button', {name:'Send for review'}))
      await expect(row).toContainText('Sent for review')
      await expect(submissions(dialog)).toContainText('No reviewed skills yet')
      await expect(page.getByRole('dialog', {name:'Promote to workspace?'})).toHaveCount(0)
      await click(button('Close settings'))
      await expect(dialog).toHaveCount(0)
      await page.goto('./dashboard.html#relay/with/admin')
      const submitted = page.locator('.skill-notice').filter({hasText:'You suggested'})
      await expect(submitted.locator('.entry-meta strong')).toHaveText('Codename')
      await expect(submitted.locator('.company-logo')).toBeVisible()
      await expect(submitted.locator('p')).toHaveText('You suggested Shift review for the workspace.')
      await expect(page.locator('.message-count')).toHaveCount(0)
      const suggestionId = await submitted.getAttribute('data-message-id')
      const submittedPill = submitted.getByRole('button',{name:'Shift review'})
      await expect(submittedPill).toHaveAttribute('data-skill-id','Shift review')
      await previewSkill(submittedPill,'Personal','Shift review','Check delays.')
      await click(submittedPill)
      await expect(dialog.getByRole('form', {name:'Edit skill'})).toBeVisible()
      await expect(page.locator('.skill-tooltip')).toHaveCount(0)
      await click(button('Close settings'))
      await expect(dialog).toHaveCount(0)
      // Leave the conversation so that the eventual decision is an unread alert.
      await page.goto('./dashboard.html#agent')
      await settingsFor(page, 'Skills')
      const reviewer = await context.newPage()
      await reviewer.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
      await reviewer.goto('./dashboard.html#agent')
      const editor = reviewer.locator('#main-content').getByLabel('Message Agent')
      await editor.fill('/shift')
      await expect(reviewer.getByText('No matching skills')).toBeVisible()
      await editor.press('Escape')
      await expect(reviewer.locator('.bell-button')).toHaveAccessibleName('Notifications, 0 unread')
      await showDrawer(reviewer)
      await click(reviewer.getByRole('link', {name:'Relay', exact:true}))
      const message = reviewer.locator('.message-contact').filter({hasText:'Shift review'})
      await expect(message).toContainText('Alex Morgan')
      await click(message)
      await expect(reviewer.locator('.message-count')).toHaveCount(0)
      await expect(reviewer).toHaveURL(url => url.hash === '#relay/' + suggestionId)
      await expect(reviewer.locator('.thread h2')).toHaveText('Alex Morgan')
      const request = reviewer.locator('.skill-notice').filter({hasText:'Alex Morgan suggested'})
      await expect(request.locator('.entry-meta strong')).toHaveText('Codename')
      await expect(request.locator('.company-logo')).toBeVisible()
      await expect(request.locator('p')).toHaveText('Alex Morgan suggested Shift review for the workspace.')
      await expect(request.locator('.avatar')).toHaveCSS('border-radius',await request.evaluate(node =>
        getComputedStyle(node).getPropertyValue('--card-radius').trim()))
      const suggestion = request.getByRole('button', {name:'Shift review'})
      await expect(suggestion.locator('.lucide-box')).toBeVisible()
      const reviewId = (await suggestion.getAttribute('data-skill-id'))!
      expect(reviewId).toBeTruthy()
      expect(reviewId).not.toBe('Shift review')
      await checkPillPadding(suggestion)
      if (!mobile) await reviewer.mouse.move(0,0)
      const rest = await colors(suggestion)
      await previewSkill(suggestion,'Candidate','Shift review','Check delays.')
      if (!mobile) await expect(suggestion).not.toHaveCSS('background-color',rest.fill)
      await click(suggestion)
      const settings = reviewer.getByRole('dialog', {name:'Settings', exact:true})
      const queue = settings.getByRole('region', {name:'Promotion candidates'})
      await expect(settings.getByRole('form', {name:'Review skill'})).toBeVisible()
      await expect(settings.getByLabel('Skill name')).toHaveValue('Shift review')
      const enable = settings.getByRole('switch', {name:'Enable for me'})
      await expect(enable).not.toBeChecked()
      await expect(enable).toHaveCSS('height', mobile ? '24px' : '20px')
      await expect(enable).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)')
      await settings.getByLabel('Skill name').fill('Team review')
      await settings.getByLabel('Instructions', {exact:true}).fill('Summarize the shift.')
      await click(enable)
      await click(settings.getByRole('button', {name:'Save', exact:true}))
      await expect(queue).toContainText('Enabled for me')
      await expect(dialog.getByText('Team review')).toHaveCount(0)
      await reviewer.keyboard.press('Escape')
      await expect(settings).toHaveCount(0)
      await reviewer.goto('./dashboard.html#agent')
      await editor.fill('/team')
      await expect(reviewer.getByRole('option', {name:/Team review/})).toContainText('Candidate')
      await expect(reviewer.getByRole('option', {name:/Team review/})).toHaveAttribute('data-skill-id',reviewId)
      await editor.press('Escape')
      await settingsFor(reviewer, 'Skills')
      await click(queue.getByRole('button', {name:'Team review'}))
      await click(settings.getByRole('button', {name:'Promote to workspace'}))
      const confirmation = reviewer.getByRole('dialog', {name:'Promote to workspace?'})
      // Publication starts the submitter's five-second notification. Keep
      // it available while checking the change in both open settings dialogs.
      await page.clock.pauseAt(now + 60_000)
      await click(confirmation.getByRole('button', {name:'Publish', exact:true}))
      await expect(queue).toContainText('No skills awaiting review')
      await expect(row).toContainText('Promoted')
      await page.bringToFront()
      await click(dialog.getByRole('region',{name:'Workspace'}).getByRole('button',{name:'Team review'}))
      await expect(dialog.getByText('Summarize the shift.')).toBeVisible()
      await expect(dialog.locator('textarea')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(page.locator('.bell-button i')).toHaveCount(0)
      const view = page.getByRole('button', {name:'View', exact:true})
      await expect(view).toBeVisible()
      // The action must still work just before automatic dismissal.
      await page.clock.fastForward(4_999)
      await expect(view).toBeVisible()
      await click(view)
      await page.clock.resume()
      await expect(submitted).toBeVisible()
      const promoted = page.locator('.skill-notice').filter({hasText:'was promoted'})
      const announcement = 'Shift review was promoted to the workspace as Team review.'
      await expect(promoted.locator('p')).toHaveText(announcement)
      const promotionId = (await promoted.getAttribute('data-message-id'))!
      expect(promotionId).toBeTruthy()
      await expect(promoted.locator('.chat-skill')).toHaveText(['Shift review','Team review'])
      await expect(promoted.locator('.chat-skill').first()).toHaveAttribute('data-skill-id',reviewId)
      await expect(promoted.locator('.chat-skill').last()).toHaveAttribute('data-skill-id',reviewId)
      await checkPillPadding(promoted.locator('.chat-skill'))
      await expect(page.locator('.message-count')).toHaveCount(0)
      await expect(dialog).toHaveCount(0)
      const published = promoted.getByRole('button', {name:'Team review'})
      await previewSkill(published,'Workspace','Team review','Summarize the shift.')
      await click(published)
      await expect(dialog.getByRole('heading', {name:'Team review'})).toBeVisible()
      await expect(dialog.getByText('Summarize the shift.')).toBeVisible()
      await expect(dialog.locator('textarea')).toHaveCount(0)
      await click(button('Close settings'))
      await expect(dialog).toHaveCount(0)
      const alias = promoted.getByRole('button', {name:'Shift review'})
      await previewSkill(alias,'Workspace','Team review','Summarize the shift.')
      await click(alias)
      await expect(dialog.getByRole('heading', {name:'Team review'})).toBeVisible()
      await expect(dialog.getByText('Summarize the shift.')).toBeVisible()
      await click(button('Back to Skills'))
      await expect(dialog.getByRole('region',{name:'Workspace'}).getByRole('button',{name:'Team review'})).toBeFocused()
      const history = submissions(dialog)
      await expect(history.getByRole('button',{name:'Shift review'})).toHaveAttribute('data-skill-id',reviewId)
      await expect(history.getByRole('button',{name:'Shift review'})).toHaveAccessibleDescription(/Promoted .*Active/)
      await expect(history.locator('.lucide-check, .lucide-x')).toHaveCount(0)
      await click(button('Close settings'))
      await expect(dialog).toHaveCount(0)
      await previewSkill(submittedPill,'Personal','Shift review','Check delays.')
      await click(submittedPill)
      await expect(dialog.getByRole('form', {name:'Edit skill'})).toBeVisible()
      await expect(dialog.getByLabel('Instructions', {exact:true})).toHaveValue('Check delays.')
      const reviewed = submissions(settings).getByRole('button',{name:'Shift review'})
      await expect(reviewed).toHaveAccessibleDescription(/Promoted .*From Alex Morgan .*Active/)
      await expect(reviewed).toHaveAttribute('data-skill-id',reviewId)
      await reviewer.bringToFront()
      await click(settings.getByRole('button',{name:'Close settings'}))
      await expect(settings).toHaveCount(0)
      await expect(reviewer.locator('.message-count, .notification-card')).toHaveCount(0)
      await reviewer.goto('./dashboard.html#relay/with/ops')
      await expect(reviewer.locator('.thread h2')).toHaveText('Alex Morgan')
      await expect(reviewer.locator('.skill-notice p')).toHaveText(['Alex Morgan suggested Shift review for the workspace.',announcement])
      const sent = reviewer.locator('.skill-notice').filter({hasText:announcement})
      await expect(sent).toHaveAttribute('data-message-id',promotionId)
      await expect(sent.locator('.chat-skill')).toHaveText(['Shift review','Team review'])
      await expect(sent.locator('.chat-skill').first()).toHaveAttribute('data-skill-id',reviewId)
      await expect(sent.locator('.chat-skill').last()).toHaveAttribute('data-skill-id',reviewId)
      const publishedByAdmin = sent.getByRole('button',{name:'Team review'})
      await previewSkill(publishedByAdmin,'Workspace','Team review','Summarize the shift.')
      await click(publishedByAdmin)
      await expect(settings.getByText('Summarize the shift.')).toBeVisible()
      await click(settings.getByRole('button',{name:'Close settings'}))
      await expect(settings).toHaveCount(0)
      await previewSkill(suggestion,'Workspace','Team review','Summarize the shift.')
      await click(suggestion)
      await expect(settings.getByText('Summarize the shift.')).toBeVisible()
      await expect(settings.locator('textarea')).toHaveCount(0)
      await reviewer.close()
    })

    test('admins can decline with a notice, publish their own skills directly and create workspace skills', async ({page, context}) => {
      const state = agentSeed()
      const createdAt = new Date().toISOString()
      state.skills = [
        {id:'own', name:'Order references', userId:'admin', instructions:'List open orders.', createdAt},
        {id:'source', name:'Inventory', userId:'ops', instructions:'Count remaining stock.', createdAt},
      ]
      state.skillCandidates = [{id:'copy', sourceId:'source', submittedBy:'ops', name:'Inventory',
        instructions:'Review submitted counts.', createdAt, revision:0, enabledFor:[]}]
      state.notifications = [{id:'notice-1',kind:'skills',senderId:'ops',userId:'admin',createdAt,read:true,
        message:'Suggested Inventory for the workspace.',skill:{action:'suggest',name:'Inventory',sourceId:'source',candidateId:'copy'}}]
      // A previous decline and the live resubmission share the same personal source.
      const previous = {...state,version:2,
        declinedSkills:[{id:'old',sourceId:'source',submittedBy:'ops',name:'Inventory',
          description:'Discarded instructions.',declinedAt:createdAt}],
        notifications:[...state.notifications,
          {id:'notice-old-decision',kind:'skills',userId:'ops',senderId:'admin',createdAt,read:false,
            message:'Inventory was declined for the workspace.',skill:{action:'decline',sourceId:'source',name:'Inventory'}},
          {id:'notice-old-request',kind:'skills',userId:'admin',senderId:'ops',createdAt,read:false,
            message:'Suggested Inventory for the workspace.',skill:{action:'suggest',candidateId:'old',sourceId:'source',name:'Inventory'}}]}
      await page.addInitScript(seed => {
        sessionStorage.setItem('forgeworks.session.user.v1', 'admin')
        const key = 'forgeworks.procurement.v1'
        if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(seed))
      }, previous)
      await page.goto('./dashboard.html#agent')
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('forgeworks.procurement.v1')!))).toEqual(state)
      const {dialog, button} = await settingsFor(page, 'Skills')
      await expect(dialog.locator('.agent-skills h3')).toHaveText(['Personal', 'Workspace', 'Promotion candidates', 'History'])
      const history = submissions(dialog)
      await expect(history).toContainText('No reviewed skills yet')
      const shared = dialog.getByRole('region', {name:'Workspace'})
      const queue = dialog.getByRole('region', {name:'Promotion candidates'})
      const personal = dialog.getByRole('region', {name:'Personal'})
      const workspaceRow = shared.getByRole('button', {name:'Order references'})
      const actions = async (section: Locator, name: string) => {
        const row = section.locator('.skill-row').first()
        if (!mobile) await row.hover()
        await click(row.getByRole('button', {name:'Skill actions'}))
        await click(dialog.getByRole('menuitem', {name}))
      }
      await actions(personal, 'Promote to workspace')
      const publish = page.getByRole('dialog', {name:'Promote to workspace?'})
      await expect(publish.getByText('Send for review')).toHaveCount(0)
      await click(publish.getByRole('button', {name:'Cancel'}))
      await expect(publish).toHaveCount(0)
      await expect(workspaceRow).toHaveCount(0)
      await actions(personal, 'Promote to workspace')
      await click(publish.getByRole('button', {name:'Publish', exact:true}))
      await expect(workspaceRow).toBeVisible()
      await expect(personal.getByText('Promoted', {exact:false})).toBeVisible()
      await expect(history.getByRole('button',{name:'Order references'})).toHaveAccessibleDescription(/Promoted .*Active/)
      await expect(queue.locator('.skill-row')).toHaveCount(1)
      await click(shared.getByRole('button', {name:'Add skill'}))
      const editor = dialog.getByRole('form', {name:'Create workspace skill'})
      await editor.getByLabel('Skill name').fill('Feedback')
      await editor.getByLabel('Instructions', {exact:true}).fill('Compare lead times.')
      await click(button('Create'))
      await expect(editor.getByText(/already has this name/)).toBeVisible()
      await editor.getByLabel('Skill name').fill('Suppliers')
      await click(button('Create'))
      await expect(shared.getByText('Suppliers')).toBeVisible()
      await expect(personal.getByText('Suppliers')).toHaveCount(0)
      await actions(queue, 'Decline')
      const decline = page.getByRole('dialog', {name:'Decline promotion?'})
      await click(decline.getByRole('button', {name:'Cancel'}))
      await expect(decline).toHaveCount(0)
      await click(queue.getByRole('button', {name:'Inventory'}))
      await click(button('Decline'))
      await click(decline.getByRole('button', {name:'Decline promotion'}))
      await expect(queue.getByText('No skills awaiting review')).toBeVisible()
      await expect(decline).toHaveCount(0)
      const archived = history.getByRole('button',{name:'Inventory'})
      await expect(archived).toBeVisible()
      await expect(archived).toHaveAttribute('data-skill-id','copy')
      await expect(archived).toHaveAccessibleDescription(/Declined .*From Alex Morgan .*Inactive/)
      await expect(history.locator('.lucide-check, .lucide-x')).toHaveCount(0)
      await expect(history.locator('.skill-row')).toHaveCount(2)
      await expect(history.getByRole('button',{name:'Skill actions'})).toHaveCount(0)
      const notices = await page.evaluate(() => JSON.parse(localStorage.getItem('forgeworks.procurement.v1')!).notifications)
      expect(notices).toEqual([expect.objectContaining({userId:'ops', kind:'skills', read:false}),expect.objectContaining({id:'notice-1'})])
      const requester = await context.newPage()
      await requester.goto('./dashboard.html#agent')
      await showDrawer(requester)
      await click(requester.getByRole('link', {name:'Relay', exact:true}))
      await click(requester.locator('.message-contact').filter({hasText:'Inventory was declined for the workspace.'}))
      await expect(requester).toHaveURL(url => url.hash === '#relay/' + notices[0].id)
      const declined = requester.locator('.skill-notice').filter({hasText:'was declined'})
      await expect(declined.locator('p')).toHaveText('Inventory was declined for the workspace.')
      await expect(declined.locator('.chat-skill')).toHaveCount(1)
      await expect(requester.locator('.message-count')).toHaveCount(0)
      const link = declined.getByRole('button', {name:'Inventory'})
      await expect(link).toHaveAttribute('data-skill-id','source')
      await previewSkill(link,'Personal','Inventory','Count remaining stock.')
      if (mobile) await link.tap()
      else await link.press('Enter')
      const list = requester.getByRole('dialog', {name:'Settings', exact:true})
      await expect(list.getByLabel('Skill name')).toHaveValue('Inventory')
      await click(list.getByRole('button', {name:'Back to Skills'}))
      await expect(list.getByRole('region', {name:'Personal'}).getByText('Inventory')).toBeVisible()
      await expect(list.getByRole('region', {name:'Workspace'}).getByText('Suppliers')).toBeVisible()
      await expect(list.getByText('Sent for review')).toHaveCount(0)
      const mine = submissions(list)
      await expect(mine.getByRole('button')).toHaveCount(1)
      const declinedSubmission = mine.getByRole('button',{name:'Inventory'})
      await expect(declinedSubmission).toHaveAccessibleDescription(/Declined .*Inactive/)
      await expect(declinedSubmission).toHaveAttribute('data-skill-id','copy')
      await click(declinedSubmission)
      await expect(list.getByText('History · Declined')).toBeVisible()
      await expect(list.locator('textarea')).toHaveCount(0)
      await click(list.getByRole('button',{name:'Back to Skills'}))
      await expect(declinedSubmission).toBeFocused()
      const original = list.getByRole('region', {name:'Personal'}).locator('.skill-row')
      await expect(original).toContainText('Declined')
      if (!mobile) await original.hover()
      await click(original.getByRole('button', {name:'Skill actions'}))
      await expect(list.getByRole('menuitem',{name:'Edit'})).toBeVisible()
      await expect(list.getByRole('menuitem',{name:'Promote to workspace'})).toHaveCount(0)
      await expect(queue.getByText('No skills awaiting review')).toBeVisible()
      await expect(page.locator('.bell-button i, .nav-panel .message-count')).toHaveCount(0)
      await requester.close()
      await click(button('Close settings'))
      await expect(dialog).toHaveCount(0)
      await page.goto('./dashboard.html#relay/with/ops')
      await page.reload()
      const originalNotice = page.locator('[data-message-id="notice-1"] .chat-skill')
      await expect(originalNotice).toHaveAttribute('data-skill-id','copy')
      await previewSkill(originalNotice,'Declined','Inventory','Review submitted counts.')
      await click(originalNotice)
      await expect(dialog.getByText('Review submitted counts.')).toBeVisible()
      await expect(dialog.locator('textarea')).toHaveCount(0)
      await click(button('Back to Skills'))
      await expect(archived).toBeFocused()
      await click(archived)
      await expect(dialog.getByText('Review submitted counts.')).toBeVisible()
      await click(button('Close settings'))
      await expect(dialog).toHaveCount(0)
      await expect(page.locator('.skill-notice')).toHaveCount(1)
      const other = await context.newPage()
      await other.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','finance'))
      await other.goto('./dashboard.html#agent')
      const colleague = await settingsFor(other, 'Skills')
      await expect(submissions(colleague.dialog)).toContainText('No reviewed skills yet')
      await expect(colleague.button('Inventory')).toHaveCount(0)
      await expect(colleague.button('Order references')).toBeVisible()
      await other.close()
    })

    test('admins manage promoted skills while the decision remains in both histories', async ({page,context}) => {
      const seed = await seedPromotedSkill(page)
      await page.emulateMedia({colorScheme:'dark'})
      await page.goto('./dashboard.html#agent')
      const {dialog, button} = await settingsFor(page, 'Skills')
      const workspace = dialog.getByRole('region', {name:'Workspace', exact:true})
      const candidates = dialog.getByRole('region', {name:'Promotion candidates'})
      const action = async (name: string) => {
        const trigger = workspace.getByRole('button', {name:'Skill actions'})
        if (!mobile) await trigger.hover()
        await click(trigger)
        await click(dialog.getByRole('menuitem', {name, exact:true}))
      }
      const original = workspace.getByRole('button',{name:'Shift handoff'})
      const history = submissions(dialog).getByRole('button',{name:'Original shift'})
      await expect(history).toHaveAccessibleDescription(/Promoted .*From Alex Morgan .*Active/)
      const reviewId = (await original.getAttribute('data-skill-id'))!
      expect(reviewId).toBeTruthy()
      await expect(history).toHaveAttribute('data-skill-id',reviewId)
      await click(original)
      await expect(dialog.getByRole('heading', {name:'Shift handoff'})).toBeVisible()
      await expect(dialog.getByText('Summarize the shift.')).toBeVisible()
      await click(button('Back to Skills'))
      await expect(original).toBeFocused()

      const reader = await context.newPage()
      await reader.emulateMedia({colorScheme:'light'})
      await reader.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'ops'))
      await reader.goto('./dashboard.html#agent')
      const member = await settingsFor(reader, 'Skills')
      const personal = member.dialog.getByRole('region', {name:'Personal'})
      await expect(personal).toContainText('Promoted')
      await expect(member.dialog.getByRole('region', {name:'Workspace'}).locator('.skill-actions')).toHaveCount(0)
      const mine = submissions(member.dialog).getByRole('button',{name:'Original shift'})
      await expect(mine).toHaveAccessibleDescription(/Promoted .*Active/)
      await click(member.dialog.getByRole('region',{name:'Workspace'}).getByRole('button',{name:'Shift handoff'}))
      await expect(member.dialog.getByText('Summarize the shift.')).toBeVisible()
      await expect(member.dialog.locator('textarea')).toHaveCount(0)

      await page.bringToFront()
      await action('Edit')
      const editor = dialog.getByRole('form', {name:'Edit workspace skill'})
      const name = editor.getByLabel('Skill name')
      await expect(name).toBeFocused()
      await expect(editor.getByLabel('Instructions', {exact:true})).toHaveValue('Summarize the shift.')
      await name.fill(' Feedback ')
      await click(button('Save'))
      await expect(editor.getByRole('alert')).toContainText('already')
      await name.fill('Team handoff')
      await editor.getByLabel('Instructions', {exact:true}).fill('Summarize open orders.')
      await click(button('Save'))
      await expect(button('Team handoff')).toBeFocused()
      await expect(member.dialog.getByRole('heading', {name:'Team handoff'})).toBeVisible()
      await expect(member.dialog.getByText('Summarize open orders.')).toBeVisible()
      await click(history)
      await expect(dialog.getByText('History · Promoted')).toBeVisible()
      await expect(dialog.getByText('Summarize the shift.')).toBeVisible()
      await expect(dialog.locator('textarea')).toHaveCount(0)
      await click(button('Back to Skills'))
      await expect(history).toBeFocused()
      await action('Delete')
      const deletion = page.getByRole('dialog', {name:'Delete workspace skill?'})
      await click(deletion.getByRole('button', {name:'Cancel'}))
      await expect(deletion).toHaveCount(0)
      await action('Edit')
      await click(button('Delete'))
      await click(deletion.getByRole('button', {name:'Delete workspace skill'}))
      await expect(workspace.getByRole('button', {name:'Add skill'})).toBeFocused()
      await expect(candidates).toContainText('No skills awaiting review')
      await expect(history).toHaveAccessibleDescription(/Promoted .*Inactive/)
      await expect(member.dialog.getByText('This skill is no longer in the workspace.')).toBeVisible()
      await reader.bringToFront()
      await click(member.button('Back to Skills'))
      await expect(personal).toContainText('Promoted')
      await expect(member.button('Team handoff')).toHaveCount(0)
      await expect(mine).toHaveAccessibleDescription(/Promoted .*Inactive/)
      await personal.getByRole('button',{name:'Skill actions'}).press('Enter')
      await expect(member.dialog.getByRole('menuitem',{name:'Edit'})).toBeVisible()
      await expect(member.dialog.getByRole('menuitem',{name:'Promote to workspace'})).toHaveCount(0)
      await reader.keyboard.press('Escape')
      await click(mine)
      await expect(member.dialog.getByText('Summarize the shift.')).toBeVisible()
      await expect(member.dialog.locator('textarea')).toHaveCount(0)
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('forgeworks.procurement.v1')!))
      expect(saved.skills).toEqual(seed.skills)
      expect(saved.workspaceSkills).toEqual([])
      expect(saved.skillCandidates ?? []).toEqual([])
      await click(member.button('Close settings'))
      await expect(member.dialog).toHaveCount(0)
      await reader.goto('./dashboard.html#relay/with/admin')
      const pill = reader.locator('.skill-notice').getByRole('button',{name:'Shift handoff'})
      await expect(pill).toHaveAttribute('data-skill-id',reviewId)
      await expect(pill).toHaveAccessibleDescription('View skill in History')
      await previewSkill(pill,'Promoted','Shift handoff','Summarize the shift.')
      await click(pill)
      await expect(member.dialog.getByText('History · Promoted')).toBeVisible()
      await click(member.button('Back to Skills'))
      await expect(mine).toBeFocused()
      await reader.close()
    })

    test('promoted skill editors and confirmations cannot overwrite changes from another tab', async ({page, context}) => {
      await seedPromotedSkill(page)
      if (!mobile) await page.setViewportSize({width:900, height:800})
      await page.emulateMedia({colorScheme:'light'})
      await page.goto('./dashboard.html#agent')
      const {dialog, button} = await settingsFor(page, 'Skills')
      const trigger = dialog.getByRole('region', {name:'Workspace', exact:true}).getByRole('button', {name:'Skill actions'})
      const other = await context.newPage()
      await other.goto('./dashboard.html')
      const change = (deleted: boolean) => other.evaluate(deleted => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        if (deleted) state.workspaceSkills = []
        else Object.assign(state.workspaceSkills[0], {name:'New version', revision:4})
        localStorage.setItem(key, JSON.stringify(state))
      }, deleted)
      await trigger.press('Enter')
      await dialog.getByRole('menuitem', {name:'Edit'}).press('Enter')
      await dialog.getByLabel('Skill name').fill('Unsaved')
      await change(false)
      await expect(dialog.getByRole('alert')).toContainText('changed')
      await expect(button('Save')).toBeDisabled()
      await expect(button('Delete')).toBeDisabled()
      await click(button('Back to Skills'))
      await expect(button('New version')).toBeFocused()
      await trigger.press('Enter')
      await dialog.getByRole('menuitem', {name:'Delete'}).press('Enter')
      const confirmation = page.getByRole('dialog', {name:'Delete workspace skill?'})
      await expect(confirmation).toHaveAccessibleDescription(/New version/)
      await change(true)
      await expect(confirmation.getByRole('alert')).toContainText('no longer available')
      await expect(confirmation.getByRole('button', {name:'Delete workspace skill'})).toBeDisabled()
      await page.keyboard.press('Escape')
      await expect(dialog.getByRole('region', {name:'Workspace'}).getByRole('button', {name:'Add skill'})).toBeFocused()
      await other.close()
    })

    test('Operational and Relay alerts remain actionable above Settings and confirmations', async ({page,context}) => {
      const seed = agentSeed()
      seed.skills = [{id:'saved', userId:'ops', name:'Keep this skill', instructions:'Do not delete.', createdAt:new Date().toISOString()}]
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), seed)
      await page.goto('./dashboard.html#relay')
      const sender = await context.newPage()
      await sender.goto('./dashboard.html')
      await page.bringToFront()
      const send = (kind:'order'|'chat') => sender.evaluate(kind => {
        const key = 'forgeworks.procurement.v1'
        const data = JSON.parse(localStorage.getItem(key)!)
        data.notifications.unshift({kind, id:kind, orderId:'REQ-1041', userId:'ops', senderId:'admin',
          message:kind + ' received', read:false, createdAt:new Date().toISOString()})
        localStorage.setItem(key,JSON.stringify(data))
      }, kind)
      const {dialog} = await settingsFor(page, 'Skills')
      await send('order')
      const order = page.locator('.notification-card').filter({hasText:'order received'})
      await expect(order).toBeVisible()
      await checkPillPadding(order.locator('.notification-action'))
      const skill = dialog.locator('.skill-row').filter({hasText:'Keep this skill'})
      if (!mobile) await skill.hover()
      await click(skill.getByRole('button',{name:'Skill actions'}))
      await click(dialog.getByRole('menuitem',{name:'Delete'}))
      const confirm = page.getByRole('dialog',{name:'Delete skill?'})
      await expect(confirm).toBeVisible()
      if (!mobile) await order.hover()
      await click(order.getByRole('button',{name:'Dismiss notification'}))
      await expect(confirm).toBeVisible()
      await send('chat')
      const chat = page.locator('.notification-card').filter({hasText:'chat received'})
      await click(chat.getByRole('button',{name:'View'}))
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      await expect(page.getByRole('log').getByText('chat received')).toBeVisible()
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('forgeworks.procurement.v1')!).skills[0].id)).toBe('saved')
      await sender.close()
    })

    test('Relay emoji conversion follows the active profile without losing a draft', async ({page,context}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const draft = page.getByRole('textbox',{name:'Message Kevin McCarthy'})
      await draft.fill('Draft ')
      const {dialog,button} = await settingsFor(page,'General')
      const preference = dialog.getByRole('switch',{name:'Automatically convert emoji names'})
      await expect(preference).toBeChecked()
      await click(preference)
      await expect(preference).not.toBeChecked()
      await click(button('Close settings'))
      await expect(dialog).toHaveCount(0)
      if (mobile) await click(page.locator('.menu-close'))
      await expect(draft).toHaveValue('Draft ')
      await click(draft)
      await draft.press('End')
      await draft.pressSequentially(':smile:')
      await expect(draft).toHaveValue('Draft :smile:')
      await page.reload()
      const reopened = await settingsFor(page,'General')
      await expect(reopened.dialog.getByRole('switch',{name:'Automatically convert emoji names'})).not.toBeChecked()
      const other = await context.newPage()
      await other.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
      await other.goto('./dashboard.html#relay/with/ops')
      const theirs = other.getByRole('textbox',{name:'Message Alex Morgan'})
      await theirs.fill(':wave:')
      await expect(theirs).toHaveValue('👋')
      await other.close()
    })

    test('Relay keeps messages aligned when the reply bar makes the conversation scrollable', async ({page}) => {
      const seed = createSeed()
      const now = Date.now()
      for (let i=0; i<6; i++) seed.notifications.unshift({
        kind:'chat', id:'order-'+i, senderId:'admin', userId:'ops', read:true,
        createdAt:new Date(now - (6-i)*1000).toISOString(), message:'Order '+i,
      })
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const log = page.getByRole('log',{name:'Conversation'})
      const parent = log.getByRole('button',{name:'Order 3',exact:true})
      await parent.waitFor()
      // Leave less than one reply bar of free space, regardless of font metrics and density.
      const viewport = await log.evaluate(async node => {
        await document.fonts.ready
        const height = node.querySelector('.thread-history')!.getBoundingClientRect().height
        return {width:innerWidth, height:Math.ceil(innerHeight - node.clientHeight + height + 8)}
      })
      await page.setViewportSize(viewport)
      const overflow = () => log.evaluate(node => node.scrollHeight > node.clientHeight)
      const layout = () => log.evaluate(node => {
        const row = node.querySelector('.thread-entry')!
        const text = row.querySelector('p')!.getBoundingClientRect()
        const controls = row.querySelector('.entry-controls')!.getBoundingClientRect()
        const day = node.querySelector('.thread-day time')!.getBoundingClientRect()
        return [node.clientWidth, text.x, text.width, controls.right, day.x]
      })
      await expect.poll(overflow).toBe(false)
      const before = await layout()
      await click(parent)
      await expect.poll(overflow).toBe(true)
      expect(await layout()).toEqual(before)
      await click(page.getByRole('button',{name:'Cancel reply'}))
      await expect(page.locator('.reply-target')).toHaveCount(0)
      expect(await overflow()).toBe(false)
      expect(await layout()).toEqual(before)
    })

    test('Relay opens a thread with one bottom composer and preserves the main draft', async ({page,browserName}) => {
      const seed = createSeed()
      seed.notifications.push({kind:'chat', id:'first', senderId:'admin', userId:'ops', createdAt:new Date().toISOString(),
        read:false, message:'Check the order'})
      await page.addInitScript(data => {
        if (!localStorage.getItem('forgeworks.procurement.v1')) localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data))
      },seed)
      await page.goto('./dashboard.html#relay')
      const list = page.locator('.messenger > aside')
      const view = page.locator('.messenger')
      await expect(list).toBeVisible()
      const full = (await view.boundingBox())!.width
      expect((await list.boundingBox())!.width).toBeCloseTo(full)
      const contact = list.locator('.message-contact').filter({hasText:'Kevin McCarthy'})
      await expect(contact).toHaveCSS('border-radius','0px')
      const edges = await contact.evaluate(node => {
        const bounds = node.getBoundingClientRect()
        const parent = node.closest('.contact-list')!
        return [bounds.left - parent.getBoundingClientRect().left, bounds.width - parent.clientWidth]
      })
      for (const offset of edges) expect(Math.abs(offset)).toBeLessThan(1)
      await click(contact)
      const thread = page.locator('.thread')
      const main = thread.getByRole('textbox',{name:'Message Kevin McCarthy'})
      await expect(main).toBeVisible()
      await expect.poll(async () => Math.round((await thread.boundingBox())!.x + (await thread.boundingBox())!.width))
        .toBe(Math.round((await view.boundingBox())!.x + full))
      if (mobile) await expect(list).toBeHidden()
      else expect((await list.boundingBox())!.width).toBeLessThan(full / 2)
      await main.fill('Another draft')
      const message = thread.getByRole('button',{name:'Check the order', exact:true})
      await expect(thread.locator('.entry-actions')).toHaveCount(0)
      const icons = thread.locator('.entry-stamp .entry-controls .icon-button')
      await expect(icons).toHaveCount(2)
      if (!mobile) await main.hover()
      for (const icon of await icons.all()) await expect(icon).toHaveCSS('opacity','0')
      if (mobile) await click(message)
      else {
        await message.hover()
        for (const icon of await icons.all()) await expect(icon).toHaveCSS('opacity','1')
        await click(thread.getByRole('button',{name:'Reply', exact:true}))
      }
      const sub = thread.getByRole('textbox',{name:'Reply to Kevin McCarthy'})
      await expect(sub).toBeFocused()
      await sub.fill('Checked')
      const next = tabToNextControl(browserName)
      await sub.press(next)
      const attach = thread.getByRole('button',{name:'Attach files'})
      await expect(attach).toBeFocused()
      await expect(attach).toHaveCSS('outline-style','solid')
      await page.keyboard.press('Shift+' + next)
      await expect(sub).toBeFocused()
      await expect(sub).toHaveCSS('outline-style','none')
      await expect(thread.locator('.composer-card')).toHaveCSS('outline-style','none')
      await click(message)
      await expect(message).toHaveAttribute('aria-pressed','false')
      if (mobile) await expect(main).not.toBeFocused()
      else await expect(main).toBeFocused()
      await expect(main).toHaveValue('Another draft')
      await click(message)
      await expect(sub).toBeFocused()
      await expect(sub).toHaveValue('')
      await sub.fill('Checked')
      await click(thread.getByRole('button',{name:'Send reply'}))
      const reply = thread.locator('.inline-replies')
      await expect(reply.locator('p')).toHaveText('Checked')
      await expect(reply.getByRole('button',{name:'Reply',exact:true})).toHaveCount(0)
      await expect(sub).not.toBeFocused()
      await click(reply.locator('p'))
      await expect(sub).not.toBeFocused()
      await expect(thread.locator('.relay-composer')).toHaveCount(1)
      await expect(thread.locator('.thread-entry[data-selected=true] p')).toHaveText('Check the order')
      const summary = thread.getByRole('button',{name:'1 reply'})
      await expect(summary).toHaveAttribute('aria-expanded','true')
      await expect(summary.locator('.avatar')).toHaveCount(0)
      await expect(summary.locator('svg')).toHaveCount(1)
      await expect(thread.locator('.thread-day time')).toHaveText(mobile ? [] : ['Today'])
      await expect(summary.locator('.reply-latest')).toBeHidden()
      await expect(thread.locator('.inline-replies .entry-meta time')).toHaveText(/^Today at /)
      await click(thread.getByRole('button',{name:mobile ? 'Back to conversation' : '1 reply'}))
      await expect(main).toHaveValue('Another draft')
      await expect(summary).toHaveAccessibleDescription(/^Last reply Today at /)
      await expect(sub).toBeHidden()
      await page.reload()
      await click(thread.getByRole('button',{name:'1 reply'}))
      await expect(thread.locator('.inline-replies p')).toHaveText('Checked')
    })

    test('Relay gives an open conversation a wider list only on desktop', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#relay')
      const list = page.getByRole('complementary',{name:'Conversations'})
      const view = page.locator('.messenger')
      const back = page.getByRole('button',{name:'Back to Relay'})
      const thread = page.locator('.thread')
      for (const width of mobile ? [320,740] : [761,1100,1540]) {
        await page.setViewportSize({width,height:710})
        await expect(list).toBeVisible()
        const full = (await view.boundingBox())!.width
        expect((await list.boundingBox())!.width).toBeCloseTo(full)
        await expect(list.locator('header, input, [role=search]')).toHaveCount(0)
        await click(page.getByRole('button',{name:'New',exact:true}))
        const to = page.getByRole('combobox',{name:'To',exact:true})
        await expect(to).toBeVisible()
        const composeList = await page.locator('.messenger > aside').boundingBox()
        await to.fill('Kevin')
        await click(page.getByRole('option',{name:/Kevin McCarthy/}))
        await click(page.getByRole('button',{name:'Open chat',exact:true}))
        await expect(page.getByRole('log')).toBeVisible()
        if (mobile) {
          expect(composeList).toBeNull()
          await expect(list).toBeHidden()
          expect((await thread.boundingBox())!.width).toBeCloseTo(full)
        } else {
          const split = (await list.boundingBox())!.width
          expect(split).toBeCloseTo(composeList!.width * 1.25, 0)
          expect((await thread.boundingBox())!.width + split).toBeCloseTo(full, 0)
          await expect(list.locator('.message-contact[aria-current=true]')).toContainText('Kevin McCarthy')
          await expect(list.locator('input, [role=search]')).toHaveCount(0)
        }
        await expect(thread.getByRole('button',{name:'Search thread'})).toBeInViewport({ratio:1})
        await expect(thread.locator('.thread-tools').getByRole('button')).toHaveCount(1)
        await click(back)
        await expect(thread).toHaveCount(0)
        expect((await list.boundingBox())!.width).toBeCloseTo(full)
      }
    })

    test('Relay and the account menu reflect live demo sessions and private clock status', async ({page, context}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), createSeed())
      await page.goto('./dashboard.html#relay')
      const avatar = page.locator('.rail-profile')
      const contact = page.locator('.message-contact').filter({hasText:'Kevin McCarthy'}).locator('.avatar')
      await expect(avatar).toHaveAttribute('data-presence','available')
      await expect(contact).toHaveAttribute('data-presence','away')
      const other = await context.newPage()
      await other.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
      await other.goto('./dashboard.html#relay')
      const peer = other.locator('.message-contact').filter({hasText:'Alex Morgan'}).locator('.avatar')
      await expect(peer).toHaveAttribute('data-presence','available')
      await expect(contact).toHaveAttribute('data-presence','available')
      await showDrawer(other)
      await click(other.locator('.rail-profile'))
      await click(other.getByRole('menuitem',{name:'Sign out'}))
      await expect(contact).toHaveAttribute('data-presence','away')
      await other.goto('./dashboard.html#relay')
      await expect(contact).toHaveAttribute('data-presence','available')
      await other.evaluate(() => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        state.users.find((user:{id:string}) => user.id === 'admin').clockedIn = false
        localStorage.setItem(key, JSON.stringify(state))
      })
      await other.reload()
      await expect(other.locator('.rail-profile')).toHaveAttribute('data-presence','clocked-out')
      await expect(peer).toHaveAttribute('data-presence','available')
      await expect(contact).toHaveAttribute('data-presence','away')
      await other.evaluate(() => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        state.users.find((user:{id:string}) => user.id === 'admin').clockedIn = true
        localStorage.setItem(key, JSON.stringify(state))
      })
      await other.close()
      await expect(contact).toHaveAttribute('data-presence','available')
      await page.bringToFront()
      await showDrawer(page)
      const menu = page.getByRole('menu',{name:'Account'})
      const arc = avatar.locator('.account-ring circle')
      await expect(arc).toHaveCSS('opacity','0')
      if (mobile) await avatar.tap()
      else await avatar.hover()
      await expect(menu).toBeVisible()
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await expect(arc).toHaveCSS('opacity','1')
      expect(await avatar.evaluate(el => {
        const dot = getComputedStyle(el, '::after')
        const ring = getComputedStyle(el.querySelector('.account-ring circle')!)
        return [dot.opacity, ring.opacity, dot.transitionDuration, ring.transitionDuration, ring.strokeDasharray]
      })).toEqual(['0','1','0s','0s','none'])
      if (!mobile) {
        await expect(page.locator('.sidebar-resizer')).toBeHidden()
        await menu.getByRole('menuitem',{name:/^Settings$/}).hover()
        await expect(avatar).toHaveAttribute('aria-expanded','true')
        await page.mouse.move(500,300)
        await expect(menu).toBeHidden()
        await expect(arc).toHaveCSS('opacity','0')
        await expect(page.locator('.sidebar-resizer')).toBeVisible()
        await avatar.focus()
        await avatar.press('Enter')
        await expect(menu.getByRole('menuitem',{name:'Switch user'})).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(avatar).toBeFocused()
      } else await avatar.tap()
      await expect(menu).toBeHidden()
    })

    test('Relay Back clears the selected row on the first frame', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      await page.goto('./dashboard.html#relay')
      const row = page.locator('.message-contact').filter({hasText:'Kyle McCarthy'})
      await click(row)
      await expect(row).toHaveAttribute('aria-current','true')
      const back = page.getByRole('button',{name:'Back to Relay'})
      await expect(back).toBeVisible()
      await page.evaluate(() => {
        const relay = document.querySelector<HTMLElement>('.messenger')!
        delete relay.dataset.firstFrame
        const observer = new MutationObserver(() => {
          if (relay.dataset.detail !== 'false') return
          observer.disconnect()
          const rows = relay.querySelectorAll('.message-contact')
          relay.dataset.firstFrame = [...rows].every(item => item.getAttribute('aria-current') !== 'true' &&
            getComputedStyle(item).backgroundColor === 'rgba(0, 0, 0, 0)') ? 'clear' : 'highlighted'
        })
        observer.observe(relay,{attributes:true,attributeFilter:['data-detail']})
      })
      await click(back)
      await expect(page.locator('.messenger')).toHaveAttribute('data-first-frame','clear')
      await expect(row).toBeVisible()
      await expect(page.locator('.message-contact[aria-current=true]')).toHaveCount(0)
    })

    test('Relay keeps empty rows steady through draft and send', async ({page}) => {
      const seed = createSeed()
      seed.users.find(user => user.id === 'finance')!.email = 'kyle@shop.example'
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data)),seed)
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#relay')
      // On mobile, the hidden list receives the draft and sent text before
      // the hash change reveals it. Only measure a rendered conversation.
      const contact = page.getByRole('complementary', {name:'Conversations'})
        .getByRole('button', {name:/^Kyle McCarthy/})
      const use = (name:string) => click(page.getByRole('button',{name,exact:true}))
      const geometry = () => contact.evaluate(el => [el,...el.querySelectorAll('.avatar,strong,.contact-snippet')].map(item => {
        const {x,y,height} = item.getBoundingClientRect()
        return [x,y,height]
      }))
      await expect(contact).toBeVisible()
      const empty = await geometry()
      await click(contact)
      const field = page.locator('.relay-composer textarea')
      await field.fill('Ready to dispatch')
      if (mobile) await use('Back to Relay')
      await expect(contact.locator('.contact-snippet')).toHaveText('Draft Ready to dispatch')
      const drafted = await geometry()
      if (mobile) {
        expect(drafted).toEqual(empty)
        await click(contact)
      } else {
        await field.clear()
        expect(await geometry()).toEqual(drafted)
        await field.fill('Ready to dispatch')
      }
      await use('Send message')
      await expect(page.getByRole('log')).toContainText('Ready to dispatch')
      await expect(page.locator('.thread-title small')).toHaveText('kyle@shop.example')
      if (mobile) await use('Back to Relay')
      await expect(contact.locator('.contact-snippet')).toHaveText('You: Ready to dispatch')
      expect(await geometry()).toEqual(drafted)
    })

    test('Relay conversation actions stay private, including reminders, pins, muted alerts and deletion', async ({page,context}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#relay/with/finance')
      await page.locator('.relay-composer textarea').fill('Original order')
      await click(page.getByRole('button',{name:'Send message'}))
      await expect(page.getByRole('log')).toContainText('Original order')
      if (mobile) await click(page.getByRole('button',{name:'Back to Relay'}))
      const row = page.locator('.conversation-row').filter({hasText:'Kyle McCarthy'})
      const contact = row.locator('.message-contact')
      const caret = row.locator('.conversation-caret')
      const menu = page.getByRole('menu',{name:/Conversation actions/})
      async function show() {
        if (mobile) {
          await contact.dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true,pointerId:3,clientX:70,clientY:180})
          await expect(menu).toBeVisible()
          await contact.dispatchEvent('pointerup',{pointerType:'touch',isPrimary:true,pointerId:3})
          await contact.dispatchEvent('click',{detail:1})
          await expect(contact).toBeVisible()
        } else {
          await contact.hover()
          await expect(caret).toHaveCSS('opacity','1')
          await caret.click()
        }
        await expect(menu).toBeVisible()
      }
      const choose = (name:string) => click(menu.getByRole('menuitem',{name,exact:true}))
      if (mobile) {
        await expect(caret).toHaveCount(0)
        await contact.dispatchEvent('pointerdown',{isPrimary:true,pointerType:'touch',clientX:70,clientY:180})
        await contact.dispatchEvent('pointermove',{pointerType:'touch',clientX:70,clientY:140})
        await contact.dispatchEvent('pointerup',{pointerType:'touch'})
      } else {
        await page.mouse.move(0,0)
        await expect(caret).toHaveCSS('opacity','0')
        await caret.focus()
        await caret.press('ArrowDown')
        await expect(menu.getByRole('menuitem').first()).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(caret).toBeFocused()
      }
      await show()
      if (!mobile) {
        await menu.hover()
        await expect(caret).toHaveAttribute('aria-expanded','true')
        await expect(caret).toHaveCSS('color','rgb(0, 0, 0)')
        await expect(caret).toHaveCSS('opacity','1')
      }
      await expect(contact).toHaveCSS('background-color','rgb(222, 223, 226)')
      await expect(contact.locator('.contact-detail')).toHaveCSS('opacity','1')
      await expect(contact.locator('.contact-detail')).toHaveAttribute('data-clock',await contact.locator('.contact-when').innerText())
      await expect(menu.getByRole('menuitem')).toHaveText(['Mark as unread','Delete','Pin','Mute'])
      await choose('Mark as unread')
      await expect(contact.locator('.unread-total')).toHaveText('[1]')
      await show()
      await choose('Pin')
      await expect(page.locator('.message-contact').first()).toContainText('Kyle McCarthy')
      await show()
      await choose('Mute')
      await page.goto('./dashboard.html#relay')
      await page.reload()
      await expect(contact.locator('[aria-label=Muted]')).toBeVisible()
      await expect(contact.locator('[aria-label=Pinned]')).toBeVisible()
      await expect(contact.locator('.unread-total')).toHaveText('[1]')
      await click(contact)
      await expect(contact.locator('.unread-total')).toHaveCount(0)
      await click(page.getByRole('button',{name:'Back to Relay'}))
      const other = await context.newPage()
      await other.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','finance'))
      await other.goto('./dashboard.html#relay')
      const partner = other.locator('.message-contact').filter({hasText:'Alex Morgan'})
      await expect(partner.locator('[aria-label=Muted],[aria-label=Pinned]')).toHaveCount(0)
      await click(partner)
      const send = async (text:string) => {
        await other.bringToFront()
        await other.locator('.relay-composer textarea').fill(text)
        await click(other.getByRole('button',{name:'Send message'}))
        await expect(other.getByRole('log')).toContainText(text)
      }
      await send('Private follow-up')
      await expect(contact.locator('.unread-total')).toHaveText('[1]')
      await expect(page.locator('.alert-surface').filter({hasText:'Private follow-up'})).toHaveCount(0)
      await page.bringToFront()
      await show()
      await choose('Mark as read')
      await expect(contact.locator('.unread-total')).toHaveCount(0)
      await show()
      await choose('Unpin')
      await show()
      await choose('Unmute')
      const banner = page.locator('.notification-card').filter({hasText:'Before muting'})
      await send('Before muting')
      await expect(banner).toBeVisible()
      await page.bringToFront()
      await show()
      await choose('Mute')
      await expect(banner).toHaveCount(0)
      await send('After muting')
      await expect(contact.locator('.unread-total')).toHaveText('[2]')
      await expect(page.locator('.notification-card').filter({hasText:'After muting'})).toHaveCount(0)
      await page.bringToFront()
      await show()
      await choose('Delete')
      const dialog = page.getByRole('dialog',{name:'Delete conversation?'})
      await click(dialog.getByRole('button',{name:'Cancel'}))
      await expect(contact).toBeVisible()
      await show()
      await choose('Delete')
      await click(dialog.getByRole('button',{name:'Delete',exact:true}))
      await expect(contact).toHaveCount(0)
      await page.reload()
      await expect(page.locator('.message-contact')).toHaveCount(1)
      await expect(other.getByRole('log')).toContainText('Original order')
      await send('New arrival')
      await expect(contact).toContainText('New arrival')
      await page.bringToFront()
      await click(contact)
      await expect(page.getByRole('log')).toContainText('New arrival')
      await expect(page.getByRole('log')).not.toContainText('Original order')
      await other.close()
    })

    if (!mobile) test('Relay swaps the timestamp and caret immediately in narrow sidebars', async ({page}) => {
      await page.setViewportSize({width:1000,height:800})
      await page.emulateMedia({reducedMotion:'no-preference'})
      const seed = createSeed()
      seed.notifications = [{kind:'chat',id:'narrow',senderId:'finance',userId:'ops',read:true,
        createdAt:new Date().toISOString(),message:'Check stock'}]
      await page.addInitScript(state => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(state)),seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const row = page.locator('.conversation-row').filter({hasText:'Check stock'})
      const time = row.locator('.contact-when')
      const caret = row.locator('.conversation-caret')
      await expect(time).toHaveCSS('opacity','1')
      await row.hover()
      await expect(caret).toHaveCSS('opacity','1')
      await expect(caret).toHaveCSS('transform','none')
      await expect(caret).toHaveCSS('transition-duration','0s')
      await expect(time).toHaveCSS('transition-duration','0s')
      await expect(time).toHaveCSS('opacity','0')
      await caret.click()
      await page.getByRole('menu',{name:/Conversation actions/}).hover()
      await expect(caret).toHaveCSS('opacity','1')
      await expect(row.locator('.message-contact')).toHaveCSS('background-color','rgb(222, 223, 226)')
      await page.keyboard.press('Escape')
      await page.mouse.move(0,0)
      await page.keyboard.press('Tab')
      await expect(time).toHaveCSS('opacity','1')
    })

    test('Relay previews use local calendar dates and Read all leaves notifications alone', async ({page}) => {
      const state = createSeed()
      const [now,today,wed,older] = await page.evaluate(() => [18,18,16,9].map((day,i) =>
        new Date(2026,11,day,i ? 10 : 14,15).toISOString()))
      await page.clock.setFixedTime(new Date(now))
      const props = {userId:'ops', read:false}
      state.notifications = [
        {...props,id:'first',kind:'chat',senderId:'admin',message:'Dispatch confirmed',createdAt:today},
        {...props,id:'second',kind:'chat',senderId:'finance',message:'Order pending',createdAt:wed},
        {...props,id:'third',kind:'skills',message:'Skill updated',createdAt:older},
        {...props,id:'other',kind:'profile',message:'Profile notification',createdAt:older},
      ]
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)),state)
      await page.goto('./dashboard.html#relay')
      const list = page.locator('.messenger > aside')
      await expect(list.locator('.contact-snippet')).toHaveText(['Dispatch confirmed','Order pending','Skill updated'])
      await expect(list.locator('time')).toHaveText([/10:15\s*AM/i,'Wed','12/9/26'])
      const details = list.locator('.contact-detail')
      for (const [i,label] of ['10:15 AM','12/16/26','12/09/26'].entries()) {
        const detail = details.nth(i)
        if (!mobile) {
          await list.locator('.message-contact').nth(i).hover()
          await expect(detail).toHaveCSS('opacity','1')
        }
        expect((await detail.getAttribute('data-clock'))!.replace(/\s+/g,' ')).toBe(label)
      }
      const read = page.locator('.topbar').getByRole('button',{name:'Mark all as read'})
      await expect(list.locator('.unread-total')).toHaveCount(3)
      await click(read)
      await expect(read).toBeDisabled()
      await expect(list.locator('.unread-total')).toHaveCount(0)
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('forgeworks.procurement.v1')!).notifications
        .filter((n:{read:boolean}) => !n.read).map((n:{id:string}) => n.id))).toEqual(['other'])
    })

    test('Relay creates a new group without sharing direct messages or their attachments', async ({page,context}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const draft = page.locator('.relay-composer textarea')
      const button = (name:string) => page.getByRole('button',{name,exact:true})
      const send = button('Send message')
      await draft.fill('Private dispatch file')
      await page.locator('.relay-composer input[type=file]').setInputFiles({
        name:'dispatch.csv',mimeType:'text/csv',buffer:Buffer.from('Order,Parts'),
      })
      await click(send)
      await expect(button('Download dispatch.csv')).toBeVisible()
      await expect(page.locator('.thread-tools').getByRole('button')).toHaveAccessibleName('Search thread')
      await click(button('Back to Relay'))
      await click(button('New'))
      const to = page.getByRole('combobox',{name:'To',exact:true})
      async function select(name:string) {
        await to.fill(name)
        await click(page.getByRole('option',{name}))
        await expect(button('Remove ' + name)).toBeVisible()
        await expect(to).toHaveValue('')
      }
      await select('Kevin McCarthy')
      await expect(button('Open chat')).toBeEnabled()
      await select('Kyle McCarthy')
      await expect(button('Create group')).toBeEnabled()
      // Delete typed text first, then remove one person per empty Backspace.
      await to.fill('k')
      await to.press('Backspace')
      await expect(to).toHaveValue('')
      await to.dispatchEvent('keydown',{key:'Backspace',isComposing:true})
      await expect(button('Create group')).toBeEnabled()
      await to.press('Backspace')
      await expect(button('Remove Kyle McCarthy')).toHaveCount(0)
      await expect(button('Remove Kevin McCarthy')).toBeVisible()
      await expect(to).toBeFocused()
      await expect(to).not.toHaveAttribute('placeholder')
      await expect(button('Open chat')).toBeEnabled()
      // Some phone keyboards only emit a deletion beforeinput event.
      await to.evaluate(field => field.dispatchEvent(new InputEvent('beforeinput',{
        inputType:'deleteContentBackward',bubbles:true,cancelable:true,
      })))
      await expect(button('Remove Kevin McCarthy')).toHaveCount(0)
      await expect(to).toHaveAttribute('placeholder','Find a workspace member')
      await expect(button('Open chat')).toBeDisabled()
      await select('Kevin McCarthy')
      await select('Kyle McCarthy')
      await click(button('Remove Kevin McCarthy'))
      await expect(button('Open chat')).toBeEnabled()
      await expect(button('Remove Kyle McCarthy')).toBeVisible()
      await select('Kevin McCarthy')
      await click(button('Create group'))
      const log = page.getByRole('log')
      await expect(page.locator('.thread-title small')).toHaveText('3 members')
      await expect(log.locator('.thread-notice')).toHaveText('You created the group')
      await expect(log.locator('.thread-notice')).toHaveCSS('text-align','center')
      await expect(log.locator('.thread-notice .avatar, .thread-notice button')).toHaveCount(0)
      await expect(log).not.toContainText('Private dispatch file')
      await draft.fill('Group dispatch update')
      await click(send)
      await expect(log).toContainText('Group dispatch update')

      const other = await context.newPage()
      await other.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','finance'))
      await other.goto('./dashboard.html#relay')
      await click(other.locator('.message-contact').filter({hasText:'Group dispatch update'}))
      await expect(other.getByRole('log')).toContainText('Group dispatch update')
      await expect(other.locator('.thread-notice')).toHaveText('Alex Morgan created the group')
      await expect(other.getByRole('log')).not.toContainText('Private dispatch file')
      await expect(other.getByRole('button',{name:'Download dispatch.csv'})).toHaveCount(0)
      await other.locator('.relay-composer textarea').fill('Confirmed')
      await click(other.getByRole('button',{name:'Send message'}))
      await expect(log).toContainText('Confirmed')
      await page.goto('./dashboard.html#relay/with/admin')
      await expect(button('Download dispatch.csv')).toBeVisible()
      await expect(log).not.toContainText('Confirmed')
      await draft.fill('Private follow-up')
      await click(send)
      await expect(log).toContainText('Private follow-up')
      await other.reload()
      await expect(other.getByRole('log')).toContainText('Confirmed')
      await expect(other.getByRole('log')).not.toContainText('Private follow-up')
      await other.close()
    })

    test('Relay group members can manage the roster and former members keep only their history', async ({page,context}) => {
      // A fourth workspace member lets Kyle invite Kevin without converting a two-person conversation.
      const state = createSeed()
      state.users.push({...state.users[0],id:'jordan',name:'Jordan Lee'})
      state.grants.jordan = []
      const groupId = 'group:12345678-1234-1234-1234-123456789012'
      const group = './dashboard.html#relay/with/' + encodeURIComponent(groupId)
      const participants = ['ops','finance','jordan']
      state.notifications = [{id:'initial',kind:'chat',groupId,userId:groupId,senderId:'ops',participants,
        readBy:participants,read:true,message:'Dispatch notes',createdAt:new Date().toISOString()}]
      await page.addInitScript(seed => {
        sessionStorage.setItem('forgeworks.session.user.v1','finance')
        if (!localStorage.getItem('forgeworks.procurement.v1')) localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed))
      },state)
      await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'})
      await page.goto(group)
      const tool = (tab:Page,name:string) => tab.locator('.thread-tools').getByRole('button',{name,exact:true})
      const namedRow = (tab:Page) => tab.locator('.message-contact strong').filter({hasText:'Dispatch team'})
      const roster = page.getByRole('dialog',{name:'Conversation members'})
      const members = tool(page,'Conversation members')
      const options = tool(page,'Conversation options')
      const add = roster.getByRole('button',{name:'Add user'})
      async function addKevin() {
        await expect(page.locator('.thread-title small')).toHaveText('3 members')
        await expect(members.locator('.avatar')).toHaveCount(4)
        await expect(members.locator('.avatar').last().locator('.lucide-plus')).toBeVisible()
        await click(options)
        await expect(page.getByRole('menuitem')).toHaveText(['Edit name'])
        await page.keyboard.press('Escape')
        if (mobile) await members.tap()
        else await members.hover()
        for (const name of ['Alex Morgan','Kyle McCarthy','Jordan Lee']) await expect(roster).toContainText(name)
        await expect(roster.getByRole('button',{name:/^Remove /})).toHaveCount(0)
        await click(add)
        const choices = page.getByRole('menu',{name:'Add user'}).getByRole('menuitem')
        await expect(choices).toHaveText(['Kevin McCarthy'])
        await expect(choices).toBeInViewport({ratio:1})
        await click(choices)
        await expect(page.locator('.thread-title small')).toHaveText('4 members')
        await expect(members.locator('.avatar')).toHaveCount(4)
        await expect(members.locator('.avatar').last().locator('.lucide-plus')).toBeVisible()
      }

      const attachment = (tab:Page) => tab.getByRole('button',{name:'Download manifest.csv'})
      async function send(tab:Page,text:string) {
        await tab.locator('.relay-composer textarea').fill(text)
        await click(tab.getByRole('button',{name:'Send message'}))
        await expect(tab.getByRole('log')).toContainText(text)
      }
      async function openRelay(id:string, route = './dashboard.html#relay') {
        const tab = await context.newPage()
        await tab.emulateMedia({reducedMotion:'reduce',colorScheme:'light'})
        await tab.addInitScript(user => sessionStorage.setItem('forgeworks.session.user.v1',user),id)
        await tab.goto(route)
        await expect(tab.locator('.messages')).toBeVisible()
        return tab
      }
      const alex = await openRelay('ops',group)
      await expect(alex.getByRole('log')).toContainText('Dispatch notes')
      await alex.locator('.relay-composer input[type=file]').setInputFiles({
        name:'manifest.csv',mimeType:'text/csv',buffer:Buffer.from('Order,Parts'),
      })
      await send(alex,'Shared dispatch update')
      await expect(attachment(page)).toBeVisible()
      // Watch the list from two sessions. Jordan already has one unread post.
      const jordan = await openRelay('jordan')
      const kevin = await openRelay('admin')
      const unread = jordan.locator('.nav-panel .message-count')
      await expect(unread).toHaveText('1')
      await page.bringToFront()
      await addKevin()
      const invite = kevin.locator('.message-contact').filter({hasText:'added you to the chat'})
      await expect(invite).toBeVisible()
      await expect(kevin.locator('.message-count, .unread-total, .notification-card')).toHaveCount(0)
      await expect(jordan.locator('.message-contact').filter({hasText:'added Kevin McCarthy'})).toBeVisible()
      await expect(unread).toHaveText('1')
      await expect(jordan.locator('.unread-total')).toHaveText('[1]')
      await expect(jordan.locator('.notification-card')).toHaveCount(0)
      await click(invite)
      await expect(attachment(kevin)).toBeVisible()
      await page.bringToFront()
      await click(options)
      await expect(page.getByRole('menuitem')).toHaveText(['Edit name','Leave conversation'])
      await click(page.getByRole('menuitem',{name:'Edit name'}))
      const edit = page.getByRole('dialog',{name:'Edit name'})
      const input = edit.getByRole('textbox',{name:'Conversation name'})
      const save = edit.getByRole('button',{name:'Save',exact:true})
      await input.fill('   ')
      await expect(save).toBeDisabled()
      await input.fill('Dispatch team')
      await click(save)
      for (const tab of [page,alex,kevin]) {
        await expect(tab.locator('.thread-title h2')).toHaveText('Dispatch team')
        await expect(namedRow(tab)).toHaveCount(1)
      }
      async function expectArchive(tab:Page,hidden:string) {
        await expect(namedRow(tab)).toHaveCount(1)
        await expect(tab.locator('.thread-title small')).toHaveText('No longer a member')
        await expect(tab.getByRole('log')).toContainText('Shared dispatch update')
        await expect(attachment(tab)).toBeVisible()
        await expect(tab.locator('.relay-composer')).toHaveCount(0)
        await expect(tool(tab,'Conversation members')).toHaveCount(0)
        await expect(tool(tab,'Conversation options')).toHaveCount(0)
        await expect(tab.getByRole('log')).not.toContainText(hidden)
        await expect(tab.locator('.message-contact').filter({hasText:hidden})).toHaveCount(0)
      }
      await click(members)
      await expect(add).toBeDisabled()
      await expect(roster.getByRole('button',{name:'Remove Kyle McCarthy'})).toHaveCount(0)
      await expect(roster.getByRole('button',{name:'Remove Alex Morgan'})).toBeEnabled()
      await click(roster.getByRole('button',{name:'Remove Kevin McCarthy'}))
      const remove = page.getByRole('dialog',{name:'Remove Kevin McCarthy?'})
      await click(remove.getByRole('button',{name:'Remove',exact:true}))
      await expect(kevin.locator('.thread-title small')).toHaveText('No longer a member')
      await expect(unread).toHaveText('1')
      await expect(jordan.locator('.notification-card')).toHaveCount(0)
      await expect(kevin.locator('.message-count, .notification-card')).toHaveCount(0)
      const afterRemoval = 'While Kevin is away'
      await send(page,afterRemoval)
      await expect(alex.getByRole('log')).toContainText(afterRemoval)
      await expect(unread).toHaveText('2')
      await expect(jordan.locator('.notification-card')).toContainText(afterRemoval)
      await expectArchive(kevin,afterRemoval)
      await kevin.reload()
      await expectArchive(kevin,afterRemoval)

      await addKevin()
      await expect(kevin.locator('.thread-title small')).toHaveText('4 members')
      await expect(kevin.getByRole('log')).toContainText(afterRemoval)
      await expect(kevin.locator('.relay-composer')).toBeVisible()
      await click(options)
      await click(page.getByRole('menuitem',{name:'Leave conversation'}))
      const leave = page.getByRole('dialog',{name:'Leave conversation?'})
      await click(leave.getByRole('button',{name:'Leave conversation',exact:true}))
      await expect(alex.locator('.thread-title small')).toHaveText('3 members')
      await expect(unread).toHaveText('2')
      await expect(kevin.locator('.message-count, .notification-card')).toHaveCount(0)
      await expect(page.locator('.message-count, .notification-card')).toHaveCount(0)
      await jordan.close()
      await alex.bringToFront()
      const afterLeaving = 'For the remaining members only'
      await send(alex,afterLeaving)
      await expect(kevin.getByRole('log')).toContainText(afterLeaving)
      // Deleting a message in the live group must not delete a former member’s copy or stored file.
      const shared = alex.locator('.thread-entry').filter({hasText:'Shared dispatch update'})
      if (mobile) await shared.locator('p').tap()
      else await shared.hover()
      await click(shared.getByRole('button',{name:'Message actions'}))
      await click(alex.getByRole('menuitem',{name:'Delete message'}))
      await click(alex.getByRole('dialog',{name:'Delete message?'}).getByRole('button',{name:'Delete message'}))
      await expect(kevin.getByRole('log')).not.toContainText('Shared dispatch update')
      await expectArchive(page,afterLeaving)
      await page.reload()
      await expectArchive(page,afterLeaving)
      await Promise.all([alex.close(),kevin.close()])
    })

    test('Relay groups notifications and chat and preserves drafts', async ({page, context}) => {
      const state = agentSeed()
      await page.clock.setFixedTime(new Date('2026-01-02T10:00:00Z'))
      state.users.find(user => user.id === 'admin')!.email = 'kevin@example.com'
      state.notifications.push({id:'note', message:'Skill promotion', kind:'skills', senderId:'admin', userId:'ops',
        read:false, createdAt:'2026-01-01T10:00:00Z'})
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
      await page.goto('./dashboard.html#relay')
      const contact = page.locator('.message-contact').filter({hasText:'Kevin McCarthy'})
      const writer = page.getByRole('textbox',{name:'Message Kevin McCarthy'})
      const compose = page.getByRole('button',{name:'New',exact:true})
      await expect(compose).toBeEnabled()
      await expect(page.locator(mobile ? '.topbar h1' : '.topbar .breadcrumb')).toHaveText('Relay')
      await expect(compose).not.toHaveAttribute('title')
      const compact = contact.locator('.contact-when')
      const detail = contact.locator('.contact-detail')
      await expect(contact.locator('time')).not.toHaveAttribute('title')
      await expect(contact.locator('time')).toHaveText(await compact.innerText())
      const skillClock = await page.evaluate(() => new Date('2026-01-01T10:00:00Z')
        .toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}))
      await expect(detail).toHaveAttribute('data-clock','Yesterday')
      await expect(contact.locator('time')).toHaveAttribute('aria-description','Yesterday at ' + skillClock)
      if (!mobile) {
        await page.mouse.move(0,0)
        await expect(compact).toHaveCSS('opacity','1')
        await expect(detail).toHaveCSS('opacity','0')
        const rest = (await compact.boundingBox())!
        await contact.hover()
        const caret = contact.locator('..').locator('.conversation-caret')
        await expect(caret).toHaveCSS('opacity','1')
        await expect(compact).toHaveCSS('opacity','0')
        await expect(detail).toHaveCSS('opacity','1')
        const fade = await caret.evaluate(node => getComputedStyle(node).transitionDuration.split(',')[0])
        await expect(detail).toHaveCSS('transition-duration',fade)
        const full = (await detail.boundingBox())!
        expect(full.x).toBeLessThan(rest.x)
        expect(full.x + full.width).toBeLessThanOrEqual((await caret.boundingBox())!.x)
        await expect(contact.locator('time')).not.toHaveAttribute('data-tooltip')
      }
      const back = page.getByRole('button',{name:'Back to Relay'})
      await expect(contact.locator('.unread-total')).toHaveText('[1]')
      const bounds = await contact.locator('strong,.unread-total,time').evaluateAll(els =>
        els.map(el => { const {y, height} = el.getBoundingClientRect(); return y + height / 2 }))
      expect(bounds).toHaveLength(3)
      expect(Math.max(...bounds) - Math.min(...bounds)).toBeLessThan(2)
      await click(contact)
      if (mobile) {
        await expect(contact).toBeHidden()
        await expect(back).toBeVisible()
      }
      await expect(page.getByRole('log').locator('p')).toHaveText('Skill promotion')
      const notice = page.getByRole('log').locator('.skill-notice')
      await expect(notice.locator('.entry-meta strong')).toHaveText('Codename')
      await expect(notice.locator('.avatar .company-logo')).toBeVisible()
      await expect(notice.locator('[data-presence], .entry-controls, .chat-skill')).toHaveCount(0)
      const skillTime = notice.locator('.entry-stamp time')
      await expect(skillTime).toHaveAttribute('datetime','2026-01-01T10:00:00Z')
      await expect(skillTime.locator('span').last()).toHaveText(skillClock)
      await expect(page.locator('.message-count')).toHaveCount(0)
      await expect(page.getByRole('button',{name:'Send message'})).toBeDisabled()
      await writer.fill('Review this')
      await writer.press('Shift+Enter')
      await page.keyboard.type('please')
      if (mobile) await click(back)
      await click(page.locator('.message-contact').filter({hasText:'Kyle McCarthy'}))
      if (mobile) await click(back)
      await click(contact)
      await expect(writer).toHaveValue('Review this\nplease')
      if (mobile) await click(page.getByRole('button',{name:'Send message'}))
      else await writer.press('Enter')
      await expect(page.getByRole('log').locator('p')).toHaveText(['Skill promotion', 'Review this please'])
      await expect(contact).toContainText('You: Review this')
      await expect(writer).toHaveValue('')
      const recipient = await context.newPage()
      await recipient.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
      await recipient.goto('./dashboard.html#relay')
      await expect(recipient.locator('.nav-panel .message-count')).toHaveText('1')
      await expect(recipient.locator('.bell-button')).toHaveAccessibleName('Notifications, 0 unread')
      await click(recipient.locator('.message-contact').filter({hasText:'Alex Morgan'}))
      await expect(recipient.getByRole('log').locator('p')).toHaveText('Review this please')
      await expect(recipient.locator('.message-count')).toHaveCount(0)
      await recipient.close()
    })

    test('Message links only open messages for the current profile', async ({page}) => {
      const state = createSeed()
      const props = {read:false, createdAt:new Date().toISOString()}
      state.notifications.push(
        {...props, id:'private', userId:'admin', kind:'skills', message:'For admin only'},
        {...props, id:'other', userId:'ops', kind:'profile', message:'Profile notification'},
        {...props, id:'mine', userId:'ops', kind:'skills', message:'My full message'}
      )
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
      for (const id of ['private', 'other', 'missing']) {
        await page.goto('./dashboard.html#relay/' + id)
        await expect(page.getByRole('heading', {name:'Message unavailable'})).toBeVisible()
        await expect(page.locator('.thread')).toHaveCount(0)
        await expect(page.locator('.nav-panel .message-count')).toHaveText('1')
      }
      await page.goto('./dashboard.html#messages/mine')
      await expect(page.locator('.thread-entry p')).toHaveText('My full message')
      await expect(page.locator('.message-count')).toHaveCount(0)
      await expect(page.locator('.bell-button')).toHaveAccessibleName('Notifications, 1 unread')
      await click(page.getByRole('button', {name:'Back to Relay'}))
      await expect(page.locator('.messages [data-read=true]').filter({hasText:'My full message'})).toHaveCount(1)
    })

    test('Relay opens the right history and keeps notifications and other profiles private', async ({page}) => {
      const state = createSeed()
      const props = {userId:'ops', read:false, createdAt:'2026-12-18T09:00:00Z'}
      state.notifications.push(
        {...props, id:'old', kind:'skills', message:'First', senderId:'admin', read:true},
        {...props, id:'other', kind:'profile', message:'Profile notification'},
        {...props, id:'second', kind:'skills', message:'Second', senderId:'finance', createdAt:'2026-12-18T10:00:00Z'},
        {...props, id:'new', kind:'skills', message:'Third', senderId:'admin', createdAt:'2026-12-18T11:00:00Z'},
        {...props, id:'private', kind:'skills', message:'Private', userId:'admin'}
      )
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
      await page.goto('./dashboard.html#relay')
      const list = page.locator('.contact-snippet')
      await expect(page.getByRole('group', {name:'Message controls'})).toHaveCount(0)
      await expect(page.getByLabel('Sort messages')).toHaveCount(0)
      const bell = page.locator('.bell-button')
      if (!mobile) await click(bell)
      await expect(page.locator('.topbar .inbox-tools')).toHaveCount(0)
      await expect(list).toHaveText(['Third','Second'])
      await click(page.locator('.message-contact').filter({hasText:'Kyle McCarthy'}))
      await expect(page.locator('.message-count').first()).toHaveText('1')
      await expect(bell).toHaveAccessibleName('Notifications, 1 unread')
      await click(page.getByRole('button',{name:'Back to Relay'}))
      await expect(page.getByRole('log', {name:'Conversation'})).toHaveCount(0)
      await expect(list).toHaveText(['Third', 'Second'])
      await click(page.locator('.message-contact').filter({hasText:'Kevin McCarthy'}))
      await expect(page.locator('.thread-entry p')).toHaveText(['First','Third'])
      await expect(page.locator('.message-count')).toHaveCount(0)
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('forgeworks.procurement.v1')!))
      expect(saved.notifications.filter((item: {read:boolean}) => !item.read).map((item: {id:string}) => item.id))
        .toEqual(['other', 'private'])
    })

    test('Relay has an independent skill alert stack and reads the selected thread', async ({page, context}) => {
      await page.addInitScript(seed => {
        const key = 'forgeworks.procurement.v1'
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(seed))
      }, agentSeed())
      await page.goto('./dashboard.html#relay')
      const messages = page.locator('.messages')
      const count = page.locator('.nav-panel .message-count')
      const bell = page.locator('.bell-button')
      await expect(messages.locator('.message-contact')).toHaveCount(2)
      await expect(messages.locator('.thread-empty')).toHaveCount(0)
      await expect(count).toHaveCount(0)
      await page.goto('./dashboard.html#catalog')
      const sender = await context.newPage()
      await sender.goto('./dashboard.html')
      await page.bringToFront()
      const send = (id: number, kind = 'skills') => sender.evaluate(({id, kind}) => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        state.notifications.unshift({kind, id:'test-' + id, userId:'ops', senderId:'admin',
          message:'Update ' + id, read:false, createdAt:new Date().toISOString()})
        localStorage.setItem(key, JSON.stringify(state))
      }, {id, kind})
      const cards = page.locator('.notification-card')
      const front = page.locator('.notification-card[data-position=front]')
      for (let i = 1; i <= 3; i++) {
        await send(i)
        await expect(front).toContainText('Update ' + i)
        await expect(count).toHaveText(String(i))
      }
      await expect(cards).toHaveCount(mobile ? 1 : 2)
      await expect(bell).toHaveAccessibleName('Notifications, 0 unread')
      await expect(bell).toHaveCSS('opacity', '1')
      await expect(bell.locator('i')).toHaveCount(0)
      await expect(front).toHaveCSS('transform', 'none')
      const {x, y, width, height} = (await front.boundingBox())!
      const viewport = page.viewportSize()!
      if (mobile) {
        expect([x, y, width]).toEqual([16, 16, viewport.width - 32])
      } else {
        expect(x + width / 2).toBeCloseTo(viewport.width / 2)
        expect(y + height).toBeCloseTo(viewport.height - 16)
        await expect(front.locator('.avatar')).toHaveText('KM')
        await expect(front).toContainText('Kevin McCarthy')
        const older = page.locator('.message-stack [data-position=back]')
        await expect(older).toContainText('Update 2')
        await expect.poll(async () => {
          const rect = (await older.boundingBox())!
          return rect.y + rect.height - (y + height)
        }).toBeCloseTo(8, 0)
      }
      const back = messages.getByRole('button', {name:'Back to Relay'})
      await click(front.getByRole('button', {name:'View'}))
      await expect(page).toHaveURL(/#relay\/test-3$/)
      const log = messages.getByRole('log')
      await expect(messages.locator('.thread h2')).toHaveText('Kevin McCarthy')
      await expect(log.locator('p')).toHaveText(['Update 1','Update 2','Update 3'])
      await expect(count).toHaveCount(0)
      await expect(cards).toHaveCount(0)
      await send(4, 'profile')
      await expect(bell).toHaveAccessibleName('Notifications, 1 unread')
      await send(5)
      await expect(log.locator('p')).toHaveCount(4)
      await expect(count).toHaveCount(0)
      await expect(bell).toHaveAccessibleName('Notifications, 1 unread')
      await click(back)
      await expect(page).toHaveURL(/#relay$/)
      const row = messages.locator('.message-contact').filter({hasText:'Kevin McCarthy'})
      await expect(row).toHaveCount(1)
      await click(bell)
      const inbox = page.locator(mobile ? '#main-content .inbox' : '.inbox-panel')
      await expect(inbox.locator('.notice-copy')).toHaveCount(1)
      await send(6)
      await expect(front).toContainText('Update 6')
      await expect(count).toHaveText('1')
      if (!mobile) await front.hover()
      await click(front.locator('.notification-dismiss'))
      await expect(cards).toHaveCount(0)
      await click(inbox.getByRole('button', {name:'Mark all as read'}))
      await expect(count).toHaveText('1')
      await click(bell)
      await expect(messages).toBeVisible()
      await click(row)
      await expect(page).toHaveURL(/#relay\/test-6$/)
      await expect(log.locator('p')).toHaveCount(5)
      await expect(count).toHaveCount(0)
      await page.reload()
      await expect(log.locator('p').last()).toHaveText('Update 6')
      await expect(cards).toHaveCount(0)
      await click(back)
      await expect(messages.locator('[data-read=false]')).toHaveCount(0)
      await sender.close()
    })

    test('Add rows highlight the background and turn the plus and label white on hover', async ({page}) => {
      await useAgent(page)
      await page.emulateMedia({colorScheme:'dark', reducedMotion:'reduce'})
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
      await page.goto('./dashboard.html#agent')
      const {dialog, button} = await settingsFor(page, 'Users')
      const layout = async (row: Locator) => {
        const label = row.locator('svg.lucide-plus:first-child + .icon-label')
        await expect(label).toBeVisible()
        await page.mouse.move(0, 0)
        const before = await row.evaluate(el => ({
          background: getComputedStyle(el).backgroundColor,
          icon: getComputedStyle(el.querySelector('svg')!).color,
          text: getComputedStyle(el.querySelector('.icon-label')!).color,
          hover: matchMedia('(hover:hover)').matches,
        }))
        expect(before.text).toBe('rgb(172, 173, 176)')
        expect(before.icon).toBe(before.text)
        await row.hover()
        const highlighted = before.hover ? 'rgb(255, 255, 255)' : before.text
        await expect(label).toHaveCSS('color', highlighted)
        await expect(row.locator('svg')).toHaveCSS('color', highlighted)
        await expect(row).toHaveCSS('background-color', before.hover ? controlHover.dark.fill : before.background)
        await page.mouse.move(0, 0)
        await expect(label).toHaveCSS('color', before.text)
        await expect(row.locator('svg')).toHaveCSS('color', before.icon)
        return row.evaluate(el => {
          const style = getComputedStyle(el)
          const icon = el.querySelector('svg')!.getBoundingClientRect()
          const text = el.querySelector('.icon-label')!.getBoundingClientRect()
          return {
            height:el.getBoundingClientRect().height, padding:style.padding, font:style.font,
            align:style.alignItems, justify:style.justifyContent,
            gap:Math.round(text.left - icon.right), size:icon.width,
          }
        })
      }
      await layout(button('Add user'))
      if (mobile) await click(button('Back to Settings'))
      await click(button('Roles'))
      const role = await layout(button('Add role'))
      const backStyle = async (name: string) => {
        const back = button('Back to ' + name)
        const backIcon = back.locator('svg.lucide-arrow-left')
        await expect(backIcon).toHaveCSS('width', '16px')
        const arrow = (await backIcon.boundingBox())!
        const close = (await button('Close settings').locator('svg').boundingBox())!
        expect(arrow.y + arrow.height / 2).toBeCloseTo(close.y + close.height / 2, 0)
        return back.locator('.icon-label').evaluate(el => getComputedStyle(el).fontSize)
      }
      await click(dialog.locator('.mg-role-count').first())
      const reference = await backStyle('Roles')
      await click(button('Back to Roles'))
      if (mobile) await click(button('Back to Settings'))
      await expect(dialog.getByRole('button', {name:'Commands'})).toHaveCount(0)
      await click(button('Skills'))
      for (const name of ['Personal', 'Workspace']) {
        const add = dialog.getByRole('region', {name, exact:true}).getByRole('button', {name:'Add skill'})
        expect(await layout(add)).toEqual(role)
        await add.press('Enter')
        await expect(dialog.getByLabel('Skill name')).toBeFocused()
        expect(await backStyle('Skills')).toBe(reference)
        await click(button('Cancel'))
        await expect(add).toBeFocused()
      }
    })

    test('chat history groups, searches and opens the current user’s accessible conversations', async ({page}) => {
      const state = agentSeed()
      const now = new Date('2026-12-17T12:00:00')
      await page.clock.setFixedTime(now)
      const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60000).toISOString()
      state.agentChats = [
        {id:'yesterday', userId:'ops', title:'Résumé', messages:[{role:'user', text:'Fall schedule', sentAt:minutesAgo(1440)}]},
        {id:'open', userId:'ops', title:'Purchase orders', messages:[{role:'agent', text:'Two deliveries', sentAt:minutesAgo(130)}]},
        {id:'latest', userId:'ops', title:'Invoices', messages:[
          {role:'user', text:'Open purchases', sentAt:minutesAgo(2880)},
          {role:'agent', text:'Reconciliation complete', sentAt:minutesAgo(11)},
        ]},
        {id:'private', userId:'finance', title:'Payroll', messages:[]},
        {id:'restricted', userId:'ops', title:'Payroll', messages:[], permission:'workspaceModel'},
      ]
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
      await page.goto('./dashboard.html#agent')
      const trigger = page.getByRole('button', {name:'Chat history', exact:true})
      const history = page.getByRole('menu', {name:'Chat history'})
      const search = page.getByRole('searchbox', {name:'Chat history'})
      const titles = history.locator('.history-title')
      const active = page.locator('.chat-title[aria-pressed=true]')
      await click(trigger)
      await expect(search).toBeFocused()
      const menu = page.locator('.chat-history')
      const selected = page.locator('.chat-tab[data-active=true]')
      expect((await menu.boundingBox())!.x).toBeCloseTo((await selected.boundingBox())!.x, 0)
      await expect(history.locator('.history-heading')).toHaveText(['Today', 'Previous'])
      await expect(titles).toHaveText(['Invoices','Purchase orders','Résumé'])
      await expect(history.locator('time')).toHaveText(['11min','2h','24h'])
      const edges = await history.locator('time').evaluateAll(times => times.map(el => el.getBoundingClientRect().right))
      expect(Math.max(...edges) - Math.min(...edges)).toBeLessThan(1)
      for (const [term, match] of [['PO','Purchase orders'], ['resume','Résumé'], ['invoicse','Invoices'], ['rcncli','Invoices']]) {
        await search.fill(term)
        await expect(titles).toHaveText([match])
      }
      await search.fill('payroll')
      await expect(history.getByRole('status')).toHaveText('No matching chats')
      // Firefox fill() can end an IME composition in the Enter frame.
      // Exercise ordinary typing here and the IME commit separately.
      await search.selectText()
      await search.pressSequentially('rcncli')
      await expect(titles).toHaveText(['Invoices'])
      await search.press('Enter')
      await expect(active).toHaveText('Invoices')
      await expect(page.locator('.chat-new')).toHaveCount(0)
      await click(active)
      await expect(search).toHaveValue('')
      await expect(history.getByRole('menuitemradio', {checked:true})).toContainText('Current')
      await expect(selected.locator('.chat-close')).toHaveCount(0)
      expect((await menu.boundingBox())!.x).toBeCloseTo((await selected.boundingBox())!.x, 0)
      await expect(history.getByRole('menuitem', {name:'New chat'})).toBeVisible()
      await click(history.getByRole('menuitemradio', {name:'Purchase orders'}))
      await expect(active).toHaveText('Purchase orders')
      // A touch scroll or a mobile focus change can move the tab strip before the menu opens.
      if (mobile) {
        await expect(history).toHaveCount(0)
        const strip = page.locator('.chat-saved')
        await expect.poll(() => strip.evaluate(row => row.scrollLeft)).toBeGreaterThan(0)
        await strip.evaluate(row => { row.scrollLeft = 0 })
        await expect.poll(() => selected.evaluate(tab => tab.getBoundingClientRect().x)).toBeGreaterThan(100)
      }
      await click(trigger)
      await expect(history.getByRole('menuitemradio', {name:'Invoices'})).toContainText('Toolbar')
      expect((await menu.boundingBox())!.x).toBeCloseTo((await selected.boundingBox())!.x, 0)
      await expect(search).toHaveCSS('outline-style','none')
      await search.press('ArrowDown')
      const newChat = history.getByRole('menuitem', {name:'New chat'})
      await expect(newChat).toBeFocused()
      await expect(newChat).toHaveCSS('outline-width','2px')
      await page.keyboard.press('Enter')
      await expect(active).toHaveText('New chat')
      await expect(page.locator('.chat-title')).toHaveText(['New chat', 'Invoices', 'Purchase orders'])
      await expect(trigger).toHaveCount(1)
      await click(trigger)
      await search.fill('invo')
      await expect(titles).toHaveText(['Invoices'])
      await search.press('ArrowDown')
      await expect(history.getByRole('menuitemradio', {name:'Invoices'})).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.locator('.chat-title')).toHaveText(['Invoices', 'Purchase orders'])
      await expect(active).toHaveText('Invoices')
    })

    test('pasting files preserves plain text, inline skills and the current draft', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const main = page.locator('#main-content')
      const input = main.getByLabel('Message Agent')
      await input.fill('Notes /feed')
      await click(page.getByRole('option', {name:/Feedback/}))
      await paste(input, 'for review')
      await expect(input).toHaveText('Notes Feedback for review')
      await expect(input.locator('b')).toHaveCount(0)
      await paste(input, 'do not paste file paths', ['screen.png', 'sample.png'])
      await paste(input, '', ['second.png'])
      await expect(input.locator('.chat-skill')).toHaveText('Feedback')
      await expect(input).toHaveText('Notes Feedback for review')
      await expect(input).toBeFocused()
      await expect(main.locator('.draft-file')).toHaveText(['screen.png','sample.png','second.png'])
      await click(main.getByRole('button', {name:'Remove sample.png'}))
      await expect(main.locator('.draft-file')).toHaveText(['screen.png','second.png'])
      await expect(main.getByRole('button', {name:'Send message'})).toBeDisabled()
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('screen.png')
      if (mobile) {
        await input.evaluate(el => {
          const dataTransfer = new DataTransfer()
          dataTransfer.items.add(new File(['content'], 'ignore.txt'))
          el.dispatchEvent(new DragEvent('drop', {dataTransfer, bubbles:true, cancelable:true}))
        })
        await expect(main.locator('.draft-file')).toHaveCount(2)
      }
    })

    if (!mobile) test('dropping files attaches to the targeted chat only', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const chat = page.locator('.agent-chat')
      const pane = page.locator('#agent-panel')
      const file = {name:'draft.csv',mimeType:'text/csv',buffer:Buffer.from('private-file-contents')}
      await page.locator('.agent-button').click()
      await expect(pane).toBeVisible()
      const input = chat.getByLabel('Message Agent')
      await input.fill('Keep the main draft')
      const drag = await page.evaluateHandle(() => {
        const data = new DataTransfer()
        data.items.add(new File(['local'], 'cancel.csv'))
        return data
      })
      await input.dispatchEvent('dragover', {dataTransfer:drag})
      await expect(chat.locator('[data-file-drag]')).toHaveCount(1)
      await input.dispatchEvent('dragleave', {dataTransfer:drag})
      await expect(chat.locator('[data-file-drag]')).toHaveCount(0)
      await drag.dispose()
      await chat.drop({files:[file,{...file,name:'order.csv'}]})
      await input.drop({files:{...file,name:'inline.csv'}})
      await expect(chat.locator('.draft-file')).toHaveText(['draft.csv','order.csv','inline.csv'])
      await expect(input).toHaveText('Keep the main draft')
      await expect(pane.locator('.draft-file')).toHaveCount(0)
      const field = pane.getByLabel('Message Agent')
      await field.fill('Panel draft')
      await paste(field, '', ['capture.png'])
      await pane.locator(':scope > .overlay-scroll').drop({files:{...file,name:'pane.csv'}})
      await pane.locator('header').drop({files:{...file,name:'header.csv'}})
      await expect(pane.locator('.draft-file')).toHaveText(['capture.png','pane.csv','header.csv'])
      await expect(field).toHaveText('Panel draft')
      await expect(chat.locator('.draft-file')).toHaveCount(3)
      await expect(page.locator('[data-file-drag]')).toHaveCount(0)
      await expect(page).toHaveURL(/#agent$/)
    })

    test('image thumbnails open a local preview and remove only the chosen file', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const image = {name:'part.png', mimeType:'image/png',
        buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')}
      for (const surface of mobile ? ['#main-content'] : ['#main-content','#agent-panel']) {
        if (surface === '#agent-panel') await page.locator('.agent-button').click()
        const chat = page.locator(surface)
        await chat.locator('[type=file]').setInputFiles([image, {...image, name:'broken.png', buffer:Buffer.from('invalid')}])
        const preview = chat.getByRole('button', {name:'Preview part.png'})
        const remove = chat.getByRole('button', {name:'Remove part.png'})
        await expect(chat.getByText('broken.png', {exact:true})).toBeVisible()
        await expect(preview.locator('img')).toBeVisible()
        const source = await preview.locator('img').getAttribute('src')
        expect(source).toMatch(/^blob:/)
        const thumb = (await preview.boundingBox())!
        const cross = (await remove.boundingBox())!
        expect(cross.x + cross.width / 2).toBeGreaterThan(thumb.x + thumb.width / 2)
        expect(cross.y + cross.height / 2).toBeLessThan(thumb.y + thumb.height / 2)
        await click(preview)
        const modal = page.getByRole('dialog', {name:'part.png'})
        await expect(modal.getByRole('img', {name:image.name})).toHaveAttribute('src',source!)
        if (mobile) await click(modal.getByRole('button', {name:'Close dialog'}))
        else await page.keyboard.press('Escape')
        await expect(modal).toHaveCount(0)
        await click(remove)
        await expect(preview).toHaveCount(0)
        await expect(chat.getByRole('button', {name:'Remove broken.png'})).toBeVisible()
        expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('blob:')
      }
    })

    test('the paperclip keeps local files private in the Agent draft', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const main = page.locator('#main-content')
      const attach = main.getByRole('button', {name:'Attach files'})
      const files = main.getByRole('group', {name:'Attachments'})
      const input = main.getByLabel('Message Agent')
      const send = main.getByRole('button', {name:'Send message'})
      const local = {name:'parts.csv', mimeType:'text/csv', buffer:Buffer.from('private-file-contents')}
      const pick = async () => {
        const choose = page.waitForEvent('filechooser')
        await click(attach)
        return choose
      }
      await input.fill('Check ')
      const chooser = await pick()
      expect(chooser.isMultiple()).toBe(true)
      await chooser.setFiles([local,{...local,name:'A very long file name '.repeat(6) + '.csv'}])
      await expect(send).toBeDisabled()
      await expect(input).toHaveText('Check')
      await expect(files.getByRole('button')).toHaveCount(2)
      expect(await main.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await click(files.getByRole('button', {name:/^Remove A very/}))
      await click(files.getByRole('button', {name:'Remove parts.csv'}))
      await expect(files).toHaveCount(0)
      await (await pick()).setFiles(local)
      await expect(files).toHaveText(local.name)
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(local.name)
      await input.press('Enter')
      await expect(send).toBeDisabled()
      await expect(input).toHaveText('Check')
      await expect(files).toHaveText(local.name)
      await expect(main.getByRole('log')).toHaveCount(0)
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('private-file-contents')
      await page.reload()
      await expect(files).toHaveCount(0)
    })

    test('Agent history renders saved replies, tags and attachments without replaying a pending response', async ({page}) => {
      const state = agentSeed()
      state.agentChats = [{id:'delivery', userId:'ops', title:'Review delivery', messages:[
        {role:'user', text:'Review delivery', skills:[{offset:7,name:'delivery'}], attachments:['parts.csv']},
        {role:'agent', text:'Two items received.'},
      ]}]
      await page.addInitScript(seed => {
        seed.agentChats[0].messages[1].sentAt = new Date().toISOString()
        localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed))
      },state)
      await page.goto('./dashboard.html#agent')
      await click(page.getByRole('button', {name:'Chat history'}))
      await click(page.getByRole('menuitemradio', {name:'Review delivery'}))
      const log = page.locator('#main-content').getByRole('log')
      await expect(log.locator('.sent-file')).toHaveText('parts.csv')
      await expect(log.locator('.chat-skill')).toHaveText('delivery')
      await expect(log.locator('.agent-thinking')).toHaveCount(0)
      await expect(log.locator('[data-role=agent]')).toHaveText('Two items received.')
      await expect(page.getByLabel('Message Agent')).toHaveAttribute('aria-placeholder','Reply…')
    })

    test('Feedback is a permanent read-only workspace skill even for admins', async ({page}) => {
      await useAgent(page)
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content').getByLabel('Message Agent')
      await input.fill('Draft  here')
      // Home scrolls the document on macOS. Set the test insertion point
      // between the two spaces so the slash command has text on both sides.
      await input.evaluate(el => window.getSelection()!.collapse(el.firstChild, 'Draft '.length))
      await page.keyboard.type('/')
      await expect(page.getByRole('button', {name:'Go to commands'})).toHaveCount(0)
      await click(page.getByRole('button', {name:'Go to skills'}))
      const dialog = page.getByRole('dialog', {name:'Settings'})
      await expect(dialog.getByRole('heading', {name:'Skills', exact:true})).toBeVisible()
      const feedback = dialog.getByRole('region', {name:'Workspace'}).getByRole('button', {name:'Feedback'})
      await click(feedback)
      await expect(dialog.getByRole('heading', {name:'Feedback'})).toBeVisible()
      await expect(dialog.locator('.agent-reference')).toHaveText('Share feedback with the codename team.')
      await expect(dialog.locator('.skill-editor, .settings-panel :is(textarea, input)')).toHaveCount(0)
      await expect(dialog.getByRole('button', {name:/^(Save|Delete|Edit|Create)/})).toHaveCount(0)
      await click(dialog.getByRole('button', {name:'Back to Skills'}))
      await expect(feedback).toBeFocused()
      await click(dialog.getByRole('region', {name:'Personal'}).getByRole('button', {name:'Add skill'}))
      await dialog.getByLabel('Skill name').fill('Temporary')
      await click(dialog.getByRole('button', {name:'Cancel'}))
      await click(dialog.getByRole('button', {name:'Close settings'}))
      await expect(input).toBeFocused()
      await page.keyboard.type('Feedback')
      await expect(input).toHaveText('Draft /Feedback here')
    })

    test('slash menu keeps the total static and only offers navigation or dismissal when relevant', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content').getByLabel('Message Agent')
      const list = page.getByRole('listbox', {name:'Skills'})
      const heading = page.locator('.skill-heading')
      const count = heading.locator('span')
      const go = page.getByRole('button', {name:'Go to skills'})
      const settings = page.getByRole('dialog', {name:'Settings'})
      await input.fill('/')
      await expect(list.getByRole('option')).toHaveCount(1)
      await expect(list.getByRole('option')).toContainText('Feedback')
      await expect(list.getByRole('option')).toContainText('Workspace')
      await expect(count).toHaveText('1')
      const size = await heading.evaluate(el => getComputedStyle(el).fontSize)
      await expect(count).toHaveCSS('font-size', size)
      await expect(go).toHaveCSS('font-size', size)
      const selected = await list.getByRole('option').evaluate(el => ({
        fill:getComputedStyle(el).backgroundColor, font:getComputedStyle(el).fontSize,
      }))
      expect(await heading.evaluate(el => {
        const right = el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight)
        return right - el.querySelector('span')!.getBoundingClientRect().right
      })).toBeCloseTo(0, 0)
      for (const label of [heading, count]) {
        if (!mobile) {
          const styles = () => label.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])
          const before = await styles()
          await label.hover()
          expect(await styles()).toEqual(before)
        }
        await click(label)
        await expect(input).toBeFocused()
        await expect(list).toBeVisible()
        await expect(settings).toHaveCount(0)
      }
      await input.fill('/f')
      await expect(go).toBeVisible()
      await input.press('ArrowDown')
      await expect(go).toHaveCSS('background-color', selected.fill)
      await expect(list.getByRole('option', {selected:true})).toHaveCount(0)
      await input.press('ArrowDown')
      await expect(list.getByRole('option', {selected:true})).toHaveText(/Feedback/)
      if (!mobile) {
        await go.hover()
        await expect(go).toHaveAttribute('data-active','true')
        await list.getByRole('option').hover()
        await expect(go).toHaveAttribute('data-active','false')
      }
      await input.fill('/FE')
      await expect(go).toHaveCount(0)
      await expect(list).toBeVisible()
      await input.fill('/fdbk')
      if (mobile) await expect(page.locator('.skill-popup .skill-preview')).toHaveCount(0)
      else await expect(page.locator('.skill-preview p')).toHaveText('Share feedback with the codename team.')
      await input.press('ArrowUp')
      await input.press(mobile ? 'Tab' : 'Enter')
      await expect(settings.getByRole('heading', {name:'Skills', exact:true})).toBeVisible()
      await expect(settings.getByRole('button', {name:'Feedback'})).toBeVisible()
      await click(settings.getByRole('button', {name:'Close settings'}))
      await expect(settings).toHaveCount(0)

      await input.fill('/zzzz')
      await expect(heading).toHaveCount(0)
      await expect(go).toHaveCount(0)
      const empty = page.getByText('No matching skills')
      const dismiss = page.getByRole('button', {name:'Dismiss', exact:true})
      const label = dismiss.getByText('Dismiss', {exact:true})
      await expect(dismiss).toHaveCSS('background-color', selected.fill)
      await expect(empty).toHaveCSS('font-size', selected.font)
      await expect(label).toHaveCSS('font-size', size)
      expect(parseFloat(selected.font)).toBeGreaterThan(parseFloat(size))
      const row = (await empty.boundingBox())!
      expect((await label.boundingBox())!.x - row.x - row.width).toBeCloseTo(8, 0)
      await click(label)
      await expect(page.locator('.skill-popup')).toHaveCount(0)
      await expect(input).toHaveText('')
      await expect(input).toBeFocused()
    })

    test('Dismiss, Tab and Escape remove only the unmatched search and leave the surrounding draft editable', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content').getByLabel('Message Agent')
      await input.fill('/fe')
      await input.press('Tab')
      await input.press('Shift+Enter')
      await page.keyboard.type('Before  after')
      // Move across the suffix consistently on macOS, Windows and Linux.
      for (let i = 0; i < ' after'.length; i++) await input.press('ArrowLeft')
      for (const action of ['Dismiss', 'Tab', 'Escape']) {
        await page.keyboard.type('/zz no skill')
        const dismiss = page.getByRole('button', {name:'Dismiss', exact:true})
        await expect(dismiss).toBeVisible()
        if (action === 'Dismiss') await click(dismiss)
        else await input.press(action)
        await expect(page.locator('.skill-popup')).toHaveCount(0)
        await expect(input).toBeFocused()
        await expect(input).toHaveText('Feedback Before after')
      }
      if (!mobile) {
        await input.press('ControlOrMeta+z')
        await expect(input).toHaveText('Feedback Before /zz no skill after')
        await input.press('ControlOrMeta+Shift+z')
      }
      await page.keyboard.type('here')
      await expect(input).toHaveText('Feedback Before here after')
      await expect(input.locator('.chat-skill')).toHaveText('Feedback')
      for (let i = 0; i < ' after'.length; i++) await input.press('ArrowRight')
      await page.keyboard.type(' /zz')
      await input.press('Escape')
      await expect(input).toHaveText('Feedback Before here after')
      await page.keyboard.type('/fe')
      await expect(page.getByRole('option', {name:/Feedback/})).toBeVisible()
      await input.press('Escape')
      await expect(page.locator('.skill-popup')).toHaveCount(0)
      await expect(input).toHaveText('Feedback Before here after /fe')
    })

    test('Feedback inserts one padded skill tag, retains the caret and omits the icon in its tooltip', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content').getByLabel('Message Agent')
      const list = page.getByRole('listbox', {name:'Skills'})
      await input.fill('/feedbcak')
      if (mobile) {
        await expect(page.locator('.skill-popup .skill-preview')).toHaveCount(0)
        await expect(list.getByRole('option')).not.toHaveAttribute('aria-describedby')
      } else await expect(page.locator('.skill-preview strong svg.lucide-box')).toBeVisible()
      await expect(list.getByRole('option')).toHaveCount(1)
      if (mobile) await list.getByRole('option').tap()
      else await input.press('Tab')
      const chip = input.locator('.chat-skill')
      await expect(chip).toHaveText('Feedback')
      await expect(chip).toHaveAttribute('data-skill-id', 'workspace:feedback')
      const icon = chip.locator('svg.lucide-box:first-child')
      await expect(icon).toBeVisible()
      await expect(chip).toHaveCSS('padding','4px 8px')
      const centers = await chip.evaluate(el => [el, ...el.children].map(node => {
        const box = node.getBoundingClientRect()
        return box.y + box.height / 2
      }))
      expect(centers[1]).toBeCloseTo(centers[0], 1)
      expect(centers[2]).toBeCloseTo(centers[0], 1)
      if (!mobile) {
        await input.press('ControlOrMeta+z')
        await expect(input).toHaveText('/feedbcak')
        await input.press('ControlOrMeta+Shift+z')
        await expect(icon).toBeVisible()
      }
      await page.keyboard.type('now')
      await expect(input).toHaveText('Feedback now')
      expect(await input.innerText()).not.toContain('\n')
      await expect(page.locator('#main-content').getByRole('button', {name:'Send message'})).toBeDisabled()
      if (mobile) await icon.tap()
      else await icon.hover()
      await expect(page.getByRole('tooltip')).toContainText('Workspace')
      await expect(page.locator('.skill-tooltip strong svg')).toHaveCount(0)
      await expect(page.getByRole('tooltip').locator('p')).toHaveText('Share feedback with the codename team.')
    })

    test('drafts never overlap the prompt after settings or an overlay', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content .chat-editor')
      const hint = () => input.evaluate(el => getComputedStyle(el,'::before').content)
      const dialog = page.getByRole('dialog',{name:'Settings'})
      await expect.poll(hint).toContain('Ask anything. / skills')
      await input.fill('Check the draft')
      // Some editors leave a trailing line break on blur, even beside a text node.
      await input.evaluate(el => el.append(document.createElement('br')))
      await settingsFor(page, 'Security & access')
      await click(dialog.getByRole('button',{name:'Close settings'}))
      await expect(dialog).toHaveCount(0)
      if (mobile) await click(page.locator('.menu-close'))
      await expect(input).toHaveText('Check the draft')
      expect(await hint()).toBe('none')
      await input.fill('Try /fee')
      await click(page.getByRole('option',{name:/Feedback/}))
      await expect(input.locator('.chat-skill')).toHaveText('Feedback')
      const picker = page.locator('#main-content .composer-tools button[aria-haspopup="dialog"]')
      await click(picker)
      await expect(picker).toHaveAttribute('aria-expanded','true')
      await page.keyboard.press('Escape')
      await expect(picker).toHaveAttribute('aria-expanded','false')
      await settingsFor(page,'Skills')
      await click(dialog.getByRole('button',{name:'Close settings'}))
      await expect(dialog).toHaveCount(0)
      if (mobile) await click(page.locator('.menu-close'))
      await expect(input).toHaveText('Try Feedback')
      await expect(input.locator('.chat-skill')).toHaveAttribute('contenteditable','false')
      expect(await hint()).toBe('none')
      await input.fill('')
      await expect.poll(hint).toContain('Ask anything. / skills')
    })

    test('Backspace removes an inline skill with its automatic space as one undoable edit', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content .chat-editor')
      const tag = input.locator('.chat-skill')
      await input.fill('Keep /feed')
      if (mobile) await page.getByRole('listbox', {name:'Skills'}).getByRole('option').tap()
      else await input.press('Tab')
      expect(await tag.evaluate(el => (el as HTMLElement).isContentEditable)).toBe(false)
      expect(await input.textContent()).toBe('Keep Feedback\u00a0')
      await page.keyboard.type('text')
      for (let i = 0; i < 4; i++) await input.press('ArrowLeft')
      if (mobile) {
        // Some virtual keyboards emit beforeinput without a keydown.
        const handled = await input.evaluate(field => !field.dispatchEvent(new InputEvent('beforeinput', {
          bubbles:true, cancelable:true, inputType:'deleteContentBackward',
        })))
        expect(handled).toBe(true)
      } else await input.press('Backspace')
      await expect(tag).toHaveCount(0)
      await expect(input).toHaveText('Keep text')
      await input.press('ControlOrMeta+z')
      await expect(tag).toHaveText('Feedback')
      expect(await input.textContent()).toBe('Keep Feedback\u00a0text')
      await expect(tag.locator('svg')).toBeVisible()
      await input.press('ControlOrMeta+Shift+z')
      await expect(input).toHaveText('Keep text')
      await page.keyboard.type('new ')
      await expect(input).toHaveText('Keep new text')

      // A manually added space and ordinary text still delete one at a time.
      await input.fill('/feed')
      await input.press('Tab')
      await page.keyboard.type(' a')
      await input.press('Backspace')
      expect(await input.textContent()).toHaveLength('Feedback  '.length)
      await input.press('Backspace')
      expect(await input.textContent()).toBe('Feedback\u00a0')
      await input.press('Backspace')
      await expect(tag).toHaveCount(0)
      await expect(input).toHaveAttribute('data-empty')
    })

    test('draft history groups typing, restores skills and honors keyboard and mobile editing intents', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content .chat-editor')
      const chip = input.locator('.chat-skill')
      const intent = (inputType:'historyUndo' | 'historyRedo') => input.evaluate((field,type) =>
        !field.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:type})),inputType)
      await input.fill('Check /feed')
      await input.press('Tab')
      await expect(chip).toHaveText('Feedback')
      await page.keyboard.type('abc')
      await input.press('ControlOrMeta+z')
      await expect(input).toHaveText('Check Feedback')
      expect(await intent('historyUndo')).toBe(true)
      await expect(input).toHaveText('Check /feed')
      await expect(chip).toHaveCount(0)
      expect(await intent('historyRedo')).toBe(true)
      await expect(chip).toHaveAttribute('contenteditable','false')
      await input.press('ControlOrMeta+Shift+z')
      await expect(input).toHaveText('Check Feedback abc')

      await input.press('Shift+ArrowLeft')
      await paste(input,'<draft>')
      await expect(input).toHaveText('Check Feedback ab<draft>')
      await expect(input.locator('draft')).toHaveCount(0)
      await input.press('ControlOrMeta+z')
      expect(await page.evaluate(() => getSelection()?.toString())).toBe('c')
      await page.keyboard.type('X')
      await input.press('ControlOrMeta+Shift+z')
      await expect(input).toHaveText('Check Feedback abX')
      await expect(chip.locator('svg')).toBeVisible()
    })

    test('IME composition cannot select a skill or consume its commit Enter', async ({page}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content .chat-editor')
      await input.fill('/feed')
      await expect(page.getByRole('option',{name:/Feedback/})).toBeVisible()
      const prevented = await input.evaluate(field => {
        const press = (key:string) => !field.dispatchEvent(new KeyboardEvent('keydown',{
          bubbles:true,cancelable:true,key,code:key,isComposing:false,
        }))
        field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
        const tab = press('Tab')
        const undo = !field.dispatchEvent(new InputEvent('beforeinput',{
          bubbles:true,cancelable:true,inputType:'historyUndo',isComposing:false,
        }))
        field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'文'}))
        return [tab,undo,press('Enter')]
      })
      expect(prevented).toEqual([false,false,false])
      await expect(input).toHaveText('/feed')
      await input.press('Tab')
      await expect(input.locator('.chat-skill')).toHaveText('Feedback')
    })

    test('long skill lists keep distant results accessible when scrolling, wrapping and filtering', async ({page}) => {
      const seed = agentSeed()
      seed.skills = Array.from({length:120}, (_, i) => ({
        id:'skill-' + i, userId:'ops', name:'Review ' + String(i).padStart(3, '0'), instructions:'Shipment ' + i,
      }))
      await page.addInitScript(state => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(state)), seed)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content').getByLabel('Message Agent')
      await input.fill('/re')
      const list = page.getByRole('listbox', {name:'Skills'})
      const active = list.getByRole('option', {selected:true})
      await expect(page.locator('.skill-heading span')).toHaveText('121')
      await expect(active).toHaveAttribute('aria-setsize','120')
      expect(await list.getByRole('option').count()).toBeLessThan(120)
      await input.press('ArrowUp')
      await expect(active).toHaveAttribute('aria-posinset','120')
      await expect(active).toBeInViewport()
      await expect(input).toHaveAttribute('aria-activedescendant', (await active.getAttribute('id'))!)
      if (mobile) await expect(page.locator('.skill-popup .skill-preview')).toHaveCount(0)
      else await expect(page.locator('.skill-preview p')).toHaveText('Shipment 119')
      await input.press('ArrowDown')
      await expect(active).toHaveAttribute('aria-posinset','1')
      await expect(active).toBeInViewport()
      const middle = list.getByRole('option', {name:/Review 060/})
      const scrollHalfway = () => list.evaluate(el => { el.scrollTop = el.scrollHeight / 2 })
      await scrollHalfway()
      await expect(middle).toBeInViewport()
      await page.keyboard.type('v')
      await expect(active).toBeInViewport()
      await scrollHalfway()
      await click(middle)
      await expect(input.locator('.chat-skill')).toHaveText('Review 060')
    })

    test('composer grows and shrinks to fit lines and respects reduced motion', async ({page}) => {
      await useAgent(page)
      await page.emulateMedia({reducedMotion:'no-preference'})
      await page.goto('./dashboard.html#agent')
      const draft = page.locator('#main-content .composer-draft')
      const input = draft.getByRole('textbox')
      await click(input)
      await page.evaluate(() => document.fonts.ready)
      const empty = (await input.boundingBox())!.height
      expect(empty).toBeLessThan(50)
      const multiline = 'One\nTwo\nThree\nFour'
      for (const value of [multiline, '']) {
        await observeMotion(draft, 'height')
        await input.fill(value)
        await expect(draft).toHaveAttribute('data-motion-finished', 'height')
        const box = (await draft.boundingBox())!
        const field = (await input.boundingBox())!
        expect(box.y + box.height).toBeCloseTo(field.y + field.height, 0)
        if (value) expect(field.height).toBeGreaterThan(empty * 2)
        else expect(field.height).toBe(empty)
      }
      await page.emulateMedia({reducedMotion:'reduce'})
      await input.fill(multiline.repeat(10))
      await expect.poll(() => input.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
      await expect.poll(() => draft.evaluate(el => el.getAnimations().length)).toBe(0)
      await input.fill('')
      await expect.poll(async () => (await input.boundingBox())!.height).toBe(empty)
    })

    if (!mobile) test('desktop slash results follow the caret in both Agent composers', async ({page}) => {
      await useAgent(page)
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#agent')
      for (const surface of ['#main-content','#agent-panel']) {
        if (surface === '#agent-panel') await page.locator('.agent-button').click()
        const field = page.locator(surface).getByLabel('Message Agent')
        await field.fill('Check /feedback')
        await page.evaluate(() => document.fonts.ready)
        const anchor = async () => {
          await expect(page.locator('.skill-preview')).toBeInViewport({ratio:.99})
          await expect.poll(() => page.evaluate(() => {
            const caret = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
            const menu = document.querySelector('.skill-suggestions')!.getBoundingClientRect()
            const x = Math.min(caret.left, window.innerWidth - menu.width - 8)
            const gap = Math.max(menu.top - caret.bottom, caret.top - menu.bottom)
            return Math.abs(menu.left - x) < 1 && Math.abs(gap - 4) < 1
          })).toBe(true)
        }
        await anchor()
        await field.press('ArrowLeft')
        await anchor()
        await field.press('End')
        await field.press('Tab')
        await expect(field.locator('.chat-skill')).toHaveText('Feedback')
      }
    })

    if (mobile) test('mobile composer stays pinned and slash results follow the caret across wraps and keyboard resizes', async ({page}) => {
      await useAgent(page)
      await page.setViewportSize({width:340, height:744})
      await page.goto('./dashboard.html#agent')
      const field = page.getByRole('textbox', {name:'Message Agent'})
      await click(field)
      await page.evaluate(() => document.fonts.ready)
      const anchor = async () => {
        await expect(page.locator('.skill-popup')).toBeVisible()
        await expect.poll(() => page.evaluate(() => {
          const popup = document.querySelector('.skill-popup')!.getBoundingClientRect()
          const card = document.querySelector('.composer-card')!.getBoundingClientRect()
          const caret = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
          const vp = window.visualViewport!
          const gap = vp.height + vp.offsetTop - card.bottom
          return Math.abs(gap - 16) < 1 && Math.abs(caret.top - popup.bottom - 4) < 3 &&
            popup.left >= 0 && popup.right <= vp.width && popup.top >= vp.offsetTop
        })).toBe(true)
      }
      await field.fill('Find /')
      await anchor()
      const track = await field.evaluateHandle(el => {
        const draft = el.parentElement!
        const errors: number[] = []
        const observer = new ResizeObserver(() => {
          const selection = window.getSelection()
          if (!selection?.isCollapsed || !selection.rangeCount || !el.contains(selection.focusNode)) return
          const caret = selection.getRangeAt(0).getBoundingClientRect()
          const clipped = caret.bottom - draft.getBoundingClientRect().bottom
          if (caret.height && clipped > 1) errors.push(clipped)
        })
        observer.observe(draft)
        return () => { observer.disconnect(); return errors }
      })
      await page.keyboard.type('fdb')
      await expect(page.getByRole('option', {name:/Feedback/})).toBeVisible()
      await anchor()
      await page.keyboard.type('z'.repeat(45))
      await expect(page.getByText('No matching skills')).toBeVisible()
      await anchor()
      await page.evaluate(() => {
        Object.defineProperties(window.visualViewport!, {height:{value:385}, offsetTop:{value:24,configurable:true}})
        window.visualViewport!.dispatchEvent(new Event('resize'))
      })
      await anchor()
      await field.fill('One\nTwo\nThree\nFour\nFive\nSix\nSeven /fe')
      await anchor()
      await field.fill('/')
      await anchor()
      await expect.poll(() => field.evaluate(el => el.parentElement!.getAnimations().length)).toBe(0)
      // Safari can finish panning a frame after its final scroll event, without resizing.
      await page.evaluate(async () => {
        const vp = window.visualViewport!
        vp.dispatchEvent(new Event('scroll'))
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
        Object.defineProperty(vp, 'offsetTop', {value:128})
      })
      await anchor()
      // Moving a touch selection handle need not produce a click or input event.
      await field.fill('/feedback')
      await expect(page.getByRole('button',{name:'Go to skills'})).toBeHidden()
      await field.evaluate(el => window.getSelection()!.collapse(el.firstChild!,1))
      await expect(page.getByRole('button',{name:'Go to skills'})).toBeVisible()
      await anchor()
      await page.getByRole('option',{name:/Feedback/}).tap()
      await expect(field.locator('.chat-skill')).toHaveText('Feedback')
      await expect(field).toContainText('feedback')
      expect(await track.evaluate(stop => stop())).toEqual([])
      await track.dispose()
    })

    test('slash results preview personal skills and insert an inline tag at the caret', async ({page,browserName}) => {
      await useAgent(page)
      await page.goto('./dashboard.html#agent')
      const input = page.locator('#main-content').getByLabel('Message Agent')
      const menu = page.getByRole('listbox', {name:'Skills'})
      const options = menu.getByRole('option')
      const preview = page.locator('.skill-preview')
      await click(input)
      await page.keyboard.type('/')
      await expect(options).toContainText(['Feedback'])
      await click(page.getByRole('button', {name:'Go to skills'}))
      const dialog = page.getByRole('dialog')
      await click(dialog.getByRole('button', {name:'Add skill'}))
      await dialog.getByLabel('Skill name').fill('Check 00')
      await dialog.getByLabel('Instructions', {exact:true}).fill('Review shipment 0')
      await click(dialog.getByRole('button', {name:'Create', exact:true}))
      await expect(dialog.getByRole('button', {name:'Check 00'})).toBeVisible()
      await click(dialog.getByRole('button', {name:'Close settings'}))
      await expect(dialog).toHaveCount(0)
      await input.fill('/chk')
      await expect(options).toHaveCount(1)
      await expect(page.locator('.skill-heading span')).toHaveText('2')
      await expect(page.getByRole('button', {name:'Go to skills'})).toHaveCount(0)
      if (mobile) await expect(preview).toHaveCount(0)
      else await expect(preview).toContainText('Review shipment 0')
      await input.press('Tab')
      const first = input.locator('[data-skill-id]')
      await expect(first).toHaveText('Check 00')
      if (mobile) await first.tap()
      else await first.hover()
      const details = page.getByRole('tooltip')
      await expect(details).toContainText('Review shipment 0')
      await expect(details.locator('strong svg')).toHaveCount(0)
      await expect(first.locator('svg.lucide-box:first-child')).toBeVisible()
      await expect(details).toContainText('Personal')
      const anchor = (await first.boundingBox())!
      const box = (await details.boundingBox())!
      expect(box.x).toBeCloseTo(anchor.x, 0)
      expect(box.y + box.height).toBeLessThan(anchor.y)
      if (mobile) {
        await details.tap()
        await expect(details).toBeVisible()
        await page.touchscreen.tap(50, 130)
      } else await page.mouse.move(0, 0)
      await expect(details).toHaveCount(0)
      await input.fill('')
      await page.evaluate(() => document.fonts.ready)
      const geometry = () => input.evaluate(el => {
        const box = el.getBoundingClientRect()
        const tools = el.closest('.composer-card')!.querySelector('.composer-tools')!.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(el.firstChild!)
        return [box.top, box.height, tools.top, range.getBoundingClientRect().top]
      })
      for (let line = 0; line < 4; line++) {
        if (line) await input.press('Shift+Enter')
        await page.keyboard.type('Use /ch')
        await expect(options).toHaveCount(1)
        await input.evaluate(async el => {
          await new Promise(requestAnimationFrame)
          await new Promise(requestAnimationFrame)
          await Promise.allSettled(el.parentElement!.getAnimations().map(animation => animation.finished))
        })
        const before = await geometry()
        if (mobile) await options.first().tap()
        else await input.press('Tab')
        await expect(first).toHaveCount(line + 1)
        expect(await geometry()).toEqual(before)
      }
      await page.evaluate(() => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        for (let i = 1; i < 18; i++) state.skills.push({
          id:'s'+i, name:'Check '+String(i).padStart(2,'0'), instructions:'Review shipment '+i, userId:'ops',
        })
        state.skills.push({id:'private', name:'Check payroll', instructions:'Private', userId:'finance'})
        localStorage.setItem(key,JSON.stringify(state))
      })
      await page.reload()
      await input.fill('Before  after')
      for (let i = 0; i < ' after'.length; i++) await input.press('ArrowLeft')
      await page.keyboard.type('/che')
      await expect(options).toHaveCount(18)
      if (mobile) await expect(preview).toHaveCount(0)
      else await expect(preview).toContainText('Review shipment 0')
      await input.press('ArrowUp')
      await expect(options.last()).toHaveAttribute('aria-selected','true')
      if (mobile) await expect(preview).toHaveCount(0)
      else await expect(preview).toContainText('Review shipment 17')
      expect(await menu.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
      await input.press('ArrowDown')
      await input.press('ArrowDown')
      await expect(options.nth(1)).toHaveAttribute('aria-selected','true')
      await expect(input).toBeFocused()
      await input.press('Tab')
      await expect(menu).toHaveCount(0)
      const chip = input.locator('[contenteditable=false]')
      await expect(chip).toHaveText('Check 01')
      await page.keyboard.type('in line')
      await expect(input).toHaveText('Before Check 01 in line after')
      for (let i = 0; i < ' after'.length; i++) await input.press('ArrowRight')
      await page.keyboard.type(' /check 12')
      await expect(options).toHaveCount(1)
      await click(options.first())
      await expect(chip).toHaveText(['Check 01','Check 12'])
      await expect(input).toBeFocused()
      await page.keyboard.type('/zzz')
      await expect(page.getByText('No matching skills')).toBeVisible()
      await input.press('Escape')
      await expect(page.locator('.skill-popup')).toHaveCount(0)
      const next = mobile ? tabToNextControl(browserName) : 'Tab'
      await input.press(next)
      await expect(page.locator('#main-content').getByRole('button', {name:'Attach files'})).toBeFocused()
      await page.keyboard.press(next)
      await expect(page.locator('#main-content').getByRole('button', {name:/^Agent model,/})).toBeFocused()
      await input.fill('https://example.test/')
      await expect(menu).toHaveCount(0)
      await input.fill('')
      await input.press('/')
      await expect(options.first()).toContainText('Check 12')
      await input.press('Escape')
      if (!mobile) {
        await page.locator('.agent-button').click()
        const pane = page.locator('#agent-panel')
        const draft = pane.getByLabel('Message Agent')
        await draft.fill('/check 05')
        await expect(preview).toContainText('Review shipment 5')
        expect((await preview.boundingBox())!.x).toBeLessThan((await menu.boundingBox())!.x)
        await draft.press('Escape')
        await expect(pane).toBeVisible()
        await expect(menu).toHaveCount(0)
        await draft.fill('/check 13')
        await draft.press('Tab')
        const inserted = draft.locator('[data-skill-id]')
        await expect(inserted).toHaveText('Check 13')
        await inserted.hover()
        await expect(page.getByRole('tooltip')).toContainText('Review shipment 13')
        const previewBox = (await preview.boundingBox())!
        const chipBox = (await inserted.boundingBox())!
        expect(previewBox.x).toBeCloseTo(chipBox.x, 0)
        expect(previewBox.y + previewBox.height).toBeLessThan(chipBox.y)
        await expect(input).toHaveText('/')
        await draft.press('End')
        for (const key of ['Tab', 'Escape']) {
          await page.keyboard.type('/zzzz')
          await draft.press(key)
          await expect(pane).toBeVisible()
          await expect(draft).toBeFocused()
          await expect(draft).toHaveText('Check 13')
        }
        await pane.getByRole('button', {name:'Close Agent'}).click()
        await page.locator('.agent-button').click()
        await expect(inserted).toHaveText('Check 13')
        await expect(input).toHaveText('/')
      }
    })

    async function connectProvider(dialog: Locator, provider = 'OpenAI') {
      const power = dialog.getByRole('switch',{name:'AI features'})
      if (!await power.isChecked()) await click(power)
      await click(dialog.getByRole('button',{name:provider,exact:true}))
      const card = dialog.locator('.provider-card').filter({hasText:provider})
      await waitForDisclosure(card.locator('.provider-content'))
      const input = card.getByLabel('API key',{exact:true})
      await expect(input).toHaveAttribute('type','password')
      await expect(card.getByRole('checkbox').first()).toBeDisabled()
      await input.fill('demo-key')
      await click(card.getByRole('button',{name:'Save',exact:true}))
      await expect(card.getByText('Demo connected')).toBeVisible()
      await expect(card.getByLabel('Replace API key',{exact:true})).toHaveValue('')
      return card
    }

    for (const scheme of ['light','dark'] as const) test('model cards, API keys and monthly allowances in '+scheme, async ({page}) => {
      await page.emulateMedia({colorScheme:scheme})
      await page.addInitScript(({mobile,scheme,initial}) => {
        sessionStorage.setItem('forgeworks.session.user.v1','admin')
        localStorage.setItem('codename.navigation.v1.admin.sidebar.compact',scheme === 'dark' ? 'compact':'full')
        if (localStorage.getItem('forgeworks.procurement.v1')) return
        const state = initial
        state.accent = mobile ? '#d8ed9c' : scheme === 'dark' ? 'Amber':'Neutral'
        localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(state))
      },{mobile,scheme,initial:createSeed()})
      await page.goto('./dashboard.html#agent')
      const {dialog,button} = await settingsFor(page,'Workspace model')
      const root = dialog.locator('.agent-settings')
      const power = root.getByRole('switch',{name:'AI features'})
      await expect(power).not.toBeChecked()
      await expect(root.locator('.provider-card')).toHaveCount(0)
      await expect(button('Allowances')).toBeDisabled()
      await click(power)
      await expect(root.locator('.provider-card')).toHaveCount(2)
      await expect(root.locator('.provider-card [aria-expanded=true]')).toHaveCount(0)
      await click(button('OpenAI'))
      await waitForDisclosure(root.locator('.provider-content'))
      const key = root.getByLabel('API key',{exact:true})
      await expect(button('Save')).toBeDisabled()
      await key.fill('sk-admin-nope')
      await click(button('Show API key'))
      await expect(key).toHaveAttribute('type','text')
      await click(button('Save'))
      await expect(root.getByRole('alert')).toBeVisible()
      await expect(key).toHaveValue('')
      await expect(key).toHaveAttribute('type','password')
      await click(button('OpenAI'))
      await expect(key).toHaveCount(0)
      const first = await connectProvider(dialog)
      await click(first.getByRole('checkbox',{name:'GPT-5.4',exact:true}))
      await expect(first.getByRole('switch')).toBeChecked()
      await click(first.getByRole('switch'))
      await expect(first.getByRole('checkbox').first()).toBeDisabled()
      await click(first.getByRole('switch'))
      await connectProvider(dialog,'Anthropic')
      await click(button('Access'))
      const box = root.locator('fieldset').filter({has:page.getByText('GPT-5.4',{exact:true})})
      await click(box.getByLabel('All eligible roles'))
      await click(box.getByLabel('Finance'))
      await expect(box.getByLabel('Workspace admin')).not.toBeChecked()
      await click(button('Allowances'))
      const cap = root.getByLabel('Workspace cap (USD)')
      await cap.fill('-2')
      await click(button('Save limits'))
      await expect(root.getByRole('alert')).toBeVisible()
      await cap.fill('50')
      await root.getByLabel('Default per user (USD)').fill('10.25')
      await click(button('Save limits'))
      await expect(root.getByText('$10.25')).toHaveCount(3)
      const edit = button('Edit allowance for Alex Morgan')
      await click(edit)
      const seat = page.getByRole('dialog',{name:'Alex Morgan'})
      await seat.getByLabel('Monthly allowance (USD)').fill('2.500001')
      await seat.getByLabel('Top-up this month (USD)').fill('5')
      await click(seat.getByRole('button',{name:'Save'}))
      await expect(root.getByText('$7.500001')).toBeVisible()
      await expect(seat).toHaveCount(0)
      await click(edit)
      await click(seat.getByRole('switch'))
      await click(seat.getByRole('button',{name:'Reset'}))
      await click(seat.getByRole('button',{name:'Save'}))
      await expect(root.getByText('Paused')).toBeVisible()
      await expect(seat).toHaveCount(0)
      expect(await root.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await click(button('Configuration'))
      await click(power)
      await expect(button('OpenAI')).toHaveCount(0)
      await click(power)
      await expect(root.getByText('Demo connected')).toHaveCount(2)
      const saved = await page.evaluate(() => JSON.stringify(localStorage))
      expect(saved).not.toContain('sk-admin-nope')
      expect(saved).not.toContain('demo-key')
      await page.reload()
      if (mobile) await page.getByRole('button',{name:'Close navigation'}).tap()
      await openModels(modelControl(page.locator('#main-content')),['codename model','GPT-5.4 nano','Claude Haiku 4.5'])
    })

    const modelControl = (root: Locator) => root.getByRole('button', {name:/^Agent model,/})
    const picker = (page: Page) => page.getByRole('dialog', {name:'Model and effort'})
    async function openModels(control: Locator, labels?: string[]) {
      const menu = picker(control.page())
      if (await control.getAttribute('aria-expanded') !== 'true') await click(control)
      await checkModelInsets(control)
      await expect(control.locator('svg')).toHaveCount(0)
      await expect(menu.getByText('Model', {exact:true})).toHaveCount(0)
      const options = menu.getByRole('group', {name:'Available models'}).getByRole('button')
      await expect(options.first()).toBeVisible()
      if (labels) await expect(options).toHaveText(labels)
      const current = menu.getByRole('group', {name:'Available models'}).getByRole('button', {pressed:true})
      await expect(current.locator('.checkmark')).toBeVisible()
      await expect(options.locator('.checkmark')).toHaveCount(1)
      await expect(current).toHaveCSS('font-size', await control.evaluate(el => getComputedStyle(el).fontSize))
      return menu
    }
    async function chooseModel(control: Locator, label: string) {
      const menu = await openModels(control)
      await click(menu.getByRole('button', {name:label, exact:true}))
      await expect(control).toContainText(label)
      await control.page().keyboard.press('Escape')
      await expect(menu).toBeHidden()
    }

    test('one model menu preserves drafts and only permanent admins can see usage', async ({page, context}) => {
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
      await page.goto('./dashboard.html#agent')
      const {dialog, button} = await settingsFor(page, 'Workspace model')
      const card = await connectProvider(dialog)
      await click(card.getByRole('checkbox',{name:'GPT-5.4 mini'}))
      await click(button('Access'))
      const medium = dialog.getByRole('checkbox',{name:'Medium'})
      await click(medium)
      // Reload after the controlled field reflects the committed Web Lock write.
      await expect(medium).not.toBeChecked()
      await expect(medium).toBeEnabled()
      await page.reload()
      if (mobile) await page.getByRole('button', {name:'Close navigation'}).tap()

      const input = page.locator('#main-content').getByRole('form', {name:'Chat input'})
      const field = input.getByRole('textbox', {name:'Message Agent'})
      const model = modelControl(input)
      const menu = picker(page)
      const effort = menu.getByRole('slider', {name:'Reasoning effort'})
      await expect(model).toHaveText('codename model')
      await expect(model).toHaveCSS('border-radius','999px')
      await checkModelInsets(model)
      const spacing = await input.evaluate(el => {
        const bounds = (selector:string) => el.querySelector(selector)!.getBoundingClientRect()
        const left = bounds('.composer-tools > .icon-button'), pill = bounds('.composer-model')
        const right = bounds('.composer-send'), row = bounds('.composer-tools')
        return [left.left - row.left, right.right - row.right, pill.right < right.left, pill.left > left.right,
          left.height === pill.height && left.top === pill.top && pill.top === right.top]
      })
      expect(spacing).toEqual([0, 0, true, true, true])
      await openModels(model, ['codename model', 'GPT-5.4 mini', 'GPT-5.4 nano'])
      await expect(effort).toHaveCount(0)
      await expect(menu).toBeInViewport({ratio:.99})
      const box = (await model.boundingBox())!
      const pickBox = (await menu.boundingBox())!
      if (mobile) expect(pickBox.y + pickBox.height).toBeCloseTo(box.y - 4, 0)
      else expect(pickBox.y).toBeCloseTo(box.y + box.height + 4, 0)
      if (mobile) await expect(page.locator('.primary-scroll')).toHaveCSS('overflow-y','hidden')
      const active = menu.getByRole('button', {name:'codename model',exact:true})
      const clear = 'rgba(0, 0, 0, 0)'
      await expect(active).toHaveCSS('background-color', clear)
      if (!mobile) {
        await active.hover()
        await expect(active).not.toHaveCSS('background-color', clear)
        await menu.getByRole('button', {name:'GPT-5.4 mini'}).hover()
        await expect(active).toHaveCSS('background-color', clear)
        await page.mouse.move(0,0)
      }
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
      await expect(model).toBeFocused()
      await field.fill('A private draft')
      await field.press('Enter')
      await expect(field).toHaveText('A private draft')
      await field.press('Shift+Enter')
      await field.pressSequentially('Second line')
      expect(await field.innerText()).toBe('A private draft\nSecond line')
      await expect(input.getByRole('button', {name:'Send message'})).toBeDisabled()
      await model.press('ArrowDown')
      await expect(active).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(model).toContainText('GPT-5.4 mini')
      await expect(menu.locator('.effort-labels button')).toHaveText(['Low','High'])
      await expect(effort).toHaveAttribute('aria-valuetext','Low')
      const size = await model.evaluate(el => getComputedStyle(el).fontSize)
      await expect(menu.locator('.effort-control label')).toHaveCSS('font-size',size)
      await expect(menu.locator('.effort-labels button').first()).toHaveCSS('font-size',size)
      await expect(model.locator('.composer-effort')).toHaveCSS('font-size',size)
      await expect(model.locator('.composer-effort')).not.toHaveCSS('color',await model.evaluate(el => getComputedStyle(el).color))
      await page.keyboard.press('Tab')
      await expect(effort).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(menu.getByRole('button', {name:'GPT-5.4 mini'})).toBeFocused()
      await effort.press('ArrowRight')
      await expect(effort).toHaveAttribute('aria-valuetext','High')
      await expect(model).toContainText('High')
      expect(await input.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await field.innerText()).toBe('A private draft\nSecond line')
      if (!mobile) {
        await page.locator('.agent-button').click()
        const pane = page.locator('#agent-panel')
        const other = modelControl(pane)
        await expect(other).toContainText('GPT-5.4 miniHigh')
        await openModels(other)
        const above = (await menu.boundingBox())!
        expect(above.y + above.height).toBeCloseTo((await other.boundingBox())!.y - 4, 0)
        await click(menu.getByRole('button', {name:'Low',exact:true}))
        await expect(model).toContainText('Low')
        await expect(pane.getByLabel('Message Agent')).toHaveText('')
        await chooseModel(other, 'codename model')
        await expect(pane).toBeVisible()
      } else {
        await chooseModel(model, 'codename model')
      }
      await expect(model).toHaveText('codename model')
      expect(await field.innerText()).toBe('A private draft\nSecond line')
      await page.reload()
      await expect(model).toHaveText('codename model')
      await expect(field).toHaveText('')
      await chooseModel(model, 'GPT-5.4 nano')
      await expect(model).toContainText(mobile ? 'High' : 'Low')
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('A private draft')

      await settingsFor(page, 'Usage')
      const usage = dialog.getByRole('region', {name:'Usage',exact:true})
      await expect(usage.getByText('Workspace cap')).toBeVisible()
      await expect(usage.getByText('No model usage this month.')).toBeVisible()
      const table = usage.getByRole('table',{name:'Usage by user'})
      await expect(table.getByRole('rowheader')).toContainText(['Alex Morgan','Kevin McCarthy','Kyle McCarthy'])
      await expect(table.locator('thead th').first()).toHaveCSS('display','table-cell')
      if (mobile) await expect(table.locator('..')).toHaveAttribute('tabindex','0')
      await expect(table.getByRole('cell')).toHaveText(Array(3).fill(['$0.00','$0.00','0','0']).flat())
      expect(await usage.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)

      const other = await context.newPage()
      await other.goto('./dashboard.html#agent')
      await other.evaluate(() => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        state.grants.ops.push('codenameModel')
        state.grants.ops.push('workspaceModel')
        const now = Date.now()
        state.delegation = {id:'test',revision:1,userId:'ops',grantedBy:'admin',permissions:['admin'],startsAt:now,expiresAt:now+600000}
        localStorage.setItem(key, JSON.stringify(state))
      })
      await other.reload()
      await openModels(modelControl(other.locator('#main-content')), ['codename model','GPT-5.4 mini','GPT-5.4 nano'])
      await click(mobile ? modelControl(other.locator('#main-content')) : other.getByLabel('Message Agent'))
      await showDrawer(other)
      await openSettings(other)
      const nav = other.getByRole('navigation', {name:'Settings sections'})
      await expect(nav.getByRole('button', {name:'Skills'})).toBeVisible()
      await expect(nav.getByRole('button', {name:'Users',exact:true})).toBeVisible()
      await expect(nav.getByRole('button', {name:'Usage',exact:true})).toHaveCount(0)
      await other.evaluate(() => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        state.workspaceModel = null
        localStorage.setItem(key,JSON.stringify(state))
      })
      await page.bringToFront()
      await expect(usage).toHaveCount(0)
      if (mobile) {
        await expect(dialog.getByRole('navigation', {name:'Settings sections'})).toBeVisible()
        await expect(dialog.locator('.nav-link[aria-current]')).toHaveCount(0)
      } else await expect(dialog.getByRole('region', {name:'General'})).toBeVisible()
      await expect(page.locator('#main-content .composer-model, .agent-button, a[href="#agent"]')).toHaveCount(0)
      await click(button('Close settings'))
      if (mobile) await page.locator('.menu-close').tap()
      await expect(page.getByRole('heading', {name:'Access restricted'})).toBeVisible()
    })

    test('provider configuration follows grants, revocation and removal across open profiles', async ({page, context}) => {
      const alex = await context.newPage()
      await useAgent(alex)
      await alex.emulateMedia({colorScheme:'dark'})
      await alex.goto('./dashboard.html#agent')
      const content = alex.locator('#main-content')
      const personal = modelControl(content)
      await openModels(personal, ['codename model'])
      await click(mobile ? personal : content.getByLabel('Message Agent'))
      await page.bringToFront()
      await page.emulateMedia({colorScheme:'light'})
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
      await page.goto('./dashboard.html#agent')
      const dialog = page.getByRole('dialog', {name:'Settings'})
      const button = (name: string) => dialog.getByRole('button', {name, exact:true})
      const select = async (name: string) => {
        if (mobile) await button('Back to Settings').tap()
        if (mobile) await button(name).tap()
        else await button(name).click()
      }
      const open = async () => {
        await showDrawer(page)
        await openUsers(page)
        await select('Workspace model')
      }
      await open()
      const usage = dialog.locator('.settings-nav .nav-link').filter({hasText:'Usage'})
      await expect(usage).toHaveCount(0)
      const card = await connectProvider(dialog)
      await click(card.getByRole('checkbox',{name:'GPT-5.4 mini'}))
      await expect(usage).toHaveCount(1)
      await select('Users')
      const access = (model: string) => dialog.getByRole('switch', {name:model, exact:true})
      const edit = () => openMemberPermissions(page, 'Alex Morgan')
      await edit()
      await expect(access('codename model')).toBeChecked()
      await expect(access('Workspace model')).not.toBeChecked()
      await access('codename model').click()
      await access('Workspace model').click()
      await button('Save permissions').click()
      await expect(personal).toContainText('GPT-5.4 mini')
      await alex.bringToFront()
      await openModels(personal, ['GPT-5.4 mini', 'GPT-5.4 nano'])
      await click(picker(alex).getByRole('button', {name:'GPT-5.4 nano',exact:true}))
      await expect(picker(alex).getByRole('slider')).toHaveAttribute('aria-valuetext','Medium')
      await expect(personal).toContainText('GPT-5.4 nano')
      await alex.reload()
      await expect(personal).toContainText('GPT-5.4 nano')
      await expect(content).not.toContainText('localhost')
      await expect(content.getByText('codename model', {exact:true})).toHaveCount(0)
      if (!mobile) {
        await alex.bringToFront()
        await alex.locator('.agent-button').click()
        const pane = modelControl(alex.locator('#agent-panel'))
        await expect(pane).toContainText('GPT-5.4 nano')
        await chooseModel(pane, 'GPT-5.4 mini')
        await expect(personal).toContainText('GPT-5.4 mini')
        await chooseModel(personal, 'GPT-5.4 nano')
        await expect(pane).toContainText('GPT-5.4 nano')
      }
      await page.bringToFront()
      await select('Workspace model')
      await click(button('OpenAI'))
      await waitForDisclosure(card.locator('.provider-content'))
      const nano = card.getByRole('checkbox',{name:'GPT-5.4 nano'})
      await expect(nano).toBeChecked()
      await click(nano)
      await expect(nano).not.toBeChecked()
      await expect(personal).toContainText('GPT-5.4 mini')
      await click(button('Remove key'))
      const confirmation = page.getByRole('dialog',{name:'Remove OpenAI key?'})
      await click(confirmation.getByRole('button',{name:'Cancel'}))
      await expect(confirmation).toHaveCount(0)
      await expect(card.getByText('Demo connected')).toBeVisible()
      await click(button('Remove key'))
      await click(confirmation.getByRole('button',{name:'Remove key'}))
      await expect(confirmation).toHaveCount(0)
      await expect(content).toContainText('No workspace provider configured.')
      await expect(personal).toBeDisabled()
      await expect(content.getByRole('button', {name:'Attach files'})).toBeDisabled()
      await expect(content.getByLabel('Message Agent')).toBeDisabled()
      await paste(content.getByLabel('Message Agent'), '', ['blocked.png'])
      await expect(content.locator('.draft-file')).toHaveCount(0)
      await expect(dialog.locator('.settings-nav .nav-link').filter({hasText:'Usage'})).toHaveCount(0)
      await select('Users')
      await edit()
      await expect(access('Workspace model')).toBeChecked()
      await access('Workspace model').click()
      await button('Save permissions').click()
      await expect(content.getByRole('heading', {name:'Access restricted'})).toBeVisible()
      await expect(alex.locator('.agent-button, #agent-panel, .chat-tabs, a[href="#agent"]')).toHaveCount(0)
      await alex.bringToFront()
      if (mobile) await alex.getByRole('button', {name:'Open navigation'}).tap()
      await openSettings(alex)
      const settings = alex.getByRole('dialog', {name:'Settings'})
      await expect(settings.getByRole('button', {name:'Workspace model'})).toHaveCount(0)
      await expect(settings.getByRole('button', {name:'Skills'})).toHaveCount(0)
      await expect(settings.getByRole('button', {name:'Commands'})).toHaveCount(0)
      await expect(settings.getByRole('heading', {name:'Agent', exact:true})).toHaveCount(0)
      if (mobile) await settings.getByRole('button', {name:'General'}).tap()
      await expect(settings.locator('option[value="agent"]')).toHaveCount(0)
      if (mobile) await settings.getByRole('button', {name:'Back to Settings', exact:true}).tap()
      const shortcuts = settings.getByRole('button', {name:'Key bindings'})
      if (mobile) await expect(shortcuts).toHaveCount(0)
      else {
        await shortcuts.click()
        await expect(settings.getByRole('button', {name:/^Toggle Agent pane,/})).toHaveCount(0)
        await expect(settings.getByRole('heading', {name:'Agent chat'})).toHaveCount(0)
      }
    })
  })
}

test('the desktop Agent pane keeps an independent draft across pane toggles', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('./dashboard.html#agent')
  const main = page.locator('#main-content').getByLabel('Message Agent')
  await main.fill('Keep this draft')
  await page.locator('.agent-button').click()
  const pane = page.locator('#agent-panel')
  const field = pane.getByLabel('Message Agent')
  await field.fill('Pane draft')
  await expect(field).toBeFocused()
  await expect(pane.locator('.composer-card')).toHaveCSS('outline-style','none')
  await expect(pane.getByRole('button', {name:'Send message'})).toBeDisabled()
  await pane.getByRole('button', {name:'Close Agent'}).click()
  await expect(main).toHaveText('Keep this draft')
  await page.locator('.agent-button').click()
  await expect(field).toHaveText('Pane draft')
})

for (const mobile of [false,true]) {
  test(`fresh and upgraded demos have empty chat history and notifications on ${mobile ? 'mobile' : 'desktop'}`, async ({page}) => {
    await useAgent(page)
    if (mobile) await page.setViewportSize({width:375,height:740})
    const key = 'forgeworks.procurement.v1'
    const checkEmpty = async () => {
      await expect(page.locator('.bell-button')).toHaveAccessibleName('Notifications, 0 unread')
      await expect(page.locator('.notification-card, .bell-button i')).toHaveCount(0)
      await page.locator('.chat-history-trigger').click()
      await expect(page.getByRole('menu', {name:'Chat history'})).toHaveText('No chat history')
      await expect(page.getByRole('searchbox', {name:'Chat history'})).toHaveCount(0)
      await page.keyboard.press('Escape')
    }
    await page.goto('./dashboard.html#agent')
    await checkEmpty()
    const state = agentSeed()
    state.accent = 'Teal'
    const previous = {...state, version:1,
      agentChats:state.users.map(({id}) => ({id, userId:id, title:'Saved chat', messages:[]})),
      notifications:state.users.map(({id}) => ({id, userId:id, kind:'profile', message:'Saved notice', read:false})),
    }
    await page.evaluate(({key, previous}) => localStorage.setItem(key, JSON.stringify(previous)), {key, previous})
    await page.reload()
    await checkEmpty()
    await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toEqual(state)
  })
}

test('Agent chat history opens each saved conversation once and keeps other tabs available', async ({page,browserName}) => {
  const nextControl = tabToNextControl(browserName)
  await page.emulateMedia({reducedMotion:'reduce'})
  const state = agentSeed()
  state.agentChats = [
    {id:'a', userId:'ops', title:'Sheet prices', messages:[{role:'user', text:'Compare quotes'}]},
    {id:'b', userId:'ops', title:'Deliveries', messages:[{role:'agent', text:'Two orders shipped'}]},
    {id:'c', userId:'finance', title:'Cash flow', messages:[]},
  ]
  await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
  await page.goto('./dashboard.html#agent')
  const tabs = page.locator('.chat-title')
  const active = page.locator('.chat-title[aria-pressed=true]')
  const options = page.getByRole('menuitemradio')
  const content = page.locator('#main-content')
  const message = content.getByLabel('Message Agent')
  await message.fill('New draft')
  await active.click()
  const newChat = page.getByRole('menuitem', {name:'New chat', exact:true})
  await expect(newChat).toHaveCount(0)
  await expect(options.locator('.history-title')).toHaveText(['Sheet prices', 'Deliveries'])
  await expect(page.getByRole('group', {name:'Previous'})).toBeVisible()
  await options.first().click()
  const trigger = page.getByRole('button', {name:'Chat history', exact:true})
  await expect(tabs).toHaveText(['Sheet prices'])
  await expect(page.locator('.chat-new')).toHaveCount(0)
  await expect(page.locator('.chat-tab[data-active=true] .chat-history-trigger')).toBeVisible()
  await expect(content).toContainText('Compare quotes')
  await expect(message).toHaveText('')
  await message.fill('Reply draft')
  await trigger.click()
  await expect(active).toHaveText('Sheet prices')
  await expect(options.first()).toHaveAttribute('aria-checked','true')
  await expect(options.first()).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)')
  await newChat.click()
  await expect(tabs).toHaveText(['New chat', 'Sheet prices'])
  await expect(active).toHaveText('New chat')
  await expect(content).not.toContainText('Compare quotes')
  await expect(message).toHaveText('New draft')
  await active.press('ArrowRight')
  await expect(message).toHaveText('Reply draft')
  await expect(tabs.last()).toBeFocused()
  await expect(tabs).toHaveText(['Sheet prices'])
  await trigger.click()
  await newChat.click()
  await expect(tabs.first()).toBeFocused()
  await trigger.click()
  await expect(newChat).toHaveCount(0)
  await options.last().click()
  await expect(content).toContainText('Two orders shipped')
  await trigger.click()
  await options.first().click()
  await expect(tabs).toHaveText(['Sheet prices', 'Deliveries'])
  await expect(active).toHaveText('Sheet prices')
  await active.press('ArrowRight')
  await expect(active).toHaveText('Deliveries')
  await active.press('ArrowLeft')
  await expect(active).toHaveText('Sheet prices')
  await tabs.last().click()
  await expect(active).toHaveText('Deliveries')
  await page.emulateMedia({reducedMotion:'no-preference'})
  const first = page.locator('.chat-saved .chat-tab').first()
  const close = first.locator('.chat-close')
  const selected = page.locator('.chat-tab[data-active=true]')
  await page.mouse.move(0, 0)
  const resting = await colors(selected)
  await active.hover()
  await expect(selected.locator('.chat-close')).toHaveCount(0)
  expect(await colors(selected)).toEqual(resting)
  await expect(trigger.locator('svg')).toHaveCSS('color','rgb(255, 255, 255)')
  await trigger.click()
  expect(await colors(selected)).toEqual(resting)
  await page.keyboard.press('Escape')
  const bounds = await first.boundingBox()
  const title = await tabs.first().boundingBox()
  await expect(close).toHaveCSS('width','36px')
  await expect(trigger).toHaveCSS('width','36px')
  await expect(close).toHaveCSS('opacity','0')
  await first.hover()
  expect(await close.evaluate(el => [getComputedStyle(el).opacity, el.getAnimations().length])).toEqual(['1', 0])
  expect(await first.boundingBox()).toEqual(bounds)
  expect(await tabs.first().boundingBox()).toEqual(title)
  await close.hover()
  await expect(close).toHaveCSS('color','rgb(255, 255, 255)')
  await close.click()
  await expect(active).toHaveText('Deliveries')
  await trigger.click()
  await options.first().click()
  await expect(tabs).toHaveText(['Deliveries', 'Sheet prices'])
  await active.focus()
  await page.keyboard.press(nextControl)
  await expect(trigger).toBeFocused()
  await expect(page.locator('.chat-close')).toHaveCount(1)
  await tabs.first().focus()
  await page.keyboard.press(nextControl)
  const focused = page.getByRole('button', {name:'Close Deliveries'})
  await expect(focused).toBeFocused()
  await expect(focused).toHaveCSS('opacity','1')
  await page.keyboard.press('Enter')
  await expect(active).toHaveText('Sheet prices')
  await expect(content).toContainText('Compare quotes')
  await expect(tabs).toHaveText(['Sheet prices'])
  await active.press('Delete')
  await expect(tabs).toHaveText(['New chat'])
  await expect(active).toHaveText('New chat')
})

test('mobile Agent shows history only on the active tab and exposes close controls on touch', async ({browser}) => {
  const page = await browser.newPage({viewport:{width:320,height:640}, hasTouch:true, isMobile:browser.browserType().name() !== 'firefox'})
  try {
    const state = agentSeed()
    state.agentChats = ['Quotes', 'Scheduled deliveries for the coming year'].map((title, i) => ({
      id:String(i), userId:'ops', title, messages:[{role:'user', text:title}],
    }))
    await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
    await page.goto('./dashboard.html#agent')
    const bell = page.locator('.bell-button')
    const draft = page.locator('.chat-new')
    await expect(draft).toBeVisible()
    for (const name of ['Quotes', 'Scheduled deliveries for the coming year']) {
      await page.locator('.chat-history-trigger').tap()
      await expect(page.locator('.primary-scroll')).toHaveCSS('overflow-y', 'hidden')
      await page.getByRole('menuitemradio', {name}).tap()
      await expect(page.locator('#main-content')).toContainText(name)
      await expect(draft).toHaveCount(0)
      await expect(page.locator('.chat-history-trigger')).toHaveCount(1)
      await expect(page.locator('.chat-tab[data-active=true] .chat-history-trigger')).toBeInViewport({ratio:0.95})
    }
    await bell.tap()
    await expect(page.locator('.chat-tabs')).toBeHidden()
    await bell.tap()
    await expect(page.locator('.chat-tab[data-active=true] .chat-close')).toHaveCount(0)
    await page.locator('.chat-title').first().tap()
    const close = page.locator('.chat-close')
    await expect(close).toHaveCSS('opacity', '1')
    await close.scrollIntoViewIfNeeded()
    await expect(close).toBeInViewport({ratio:0.95})
    await close.tap()
    await expect(page.locator('#main-content')).toContainText('Quotes')
    await expect(close).toHaveCount(0)
    await page.locator('.chat-history-trigger').tap()
    await page.getByRole('menuitem', {name:'New chat'}).tap()
    await close.tap()
    await expect(page.locator('.chat-saved')).toHaveCount(0)
    await expect(draft.locator('.chat-title')).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await page.close()
  }
})

test('Agent and Notifications share one desktop column in either opening order', async ({page}) => {
  await useAgent(page)
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.goto('./dashboard.html#catalog')
  await page.locator('.buy-card').first().waitFor()
  const agent = page.locator('.agent-button')
  const bell = page.locator('.bell-button')
  const panes = page.locator('.side-pane')
  const main = page.locator('.work-body')
  const finish = () => page.evaluate(() => document.getAnimations().forEach(animation => animation.finish()))
  await page.addStyleTag({content: '.workspace { --nav-duration-ms:10000; }'})
  for (const first of [agent, bell]) {
    const second = first === agent ? bell : agent
    const primary = page.locator(first === agent ? '.agent-panel' : '.inbox-panel')
    const origin = (await first.boundingBox())!
    await first.click()
    const frames = await primary.evaluate(el => {
      const animations = el.getAnimations()
      return [0, .5].map(fraction => {
        for (const animation of animations) {
          animation.pause()
          animation.currentTime = Number(animation.effect!.getTiming().duration) * fraction
        }
        return el.getBoundingClientRect().toJSON()
      })
    })
    await finish()
    const full = (await primary.boundingBox())!
    for (const prop of ['x', 'y', 'width', 'height'] as const) {
      expect(frames[0][prop]).toBeCloseTo(origin[prop], 1)
      expect(frames[1][prop]).toBeCloseTo((origin[prop] + full[prop]) / 2, 1)
    }
    const body = (await main.boundingBox())!
    expect(full.height).toBeCloseTo(body.height)
    await second.click()
    const mid = await panes.evaluateAll(elements => {
      for (const el of elements) for (const animation of el.getAnimations()) {
        animation.pause()
        animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
      }
      return elements.map(el => el.getBoundingClientRect().height)
    })
    expect(Math.max(...mid)).toBeGreaterThan(full.height / 2)
    expect(Math.max(...mid)).toBeLessThan(full.height)
    expect(Math.min(...mid)).toBeGreaterThan(0)
    await finish()
    const [top, bottom] = await panes.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().toJSON()))
    expect(top.height).toBeCloseTo(bottom.height)
    expect(top.y).toBeCloseTo(body.y)
    expect(bottom.bottom).toBeCloseTo(body.y + body.height)
    expect(bottom.top - top.bottom).toBeCloseTo(8)
    expect(await main.boundingBox()).toEqual(body)
    await second.click()
    await second.click()
    await second.click()
    await finish()
    expect(await primary.boundingBox()).toEqual(full)
    await first.press('Escape')
    await finish()
    await expect(first).toBeFocused()
    await expect(page.locator('.side-pane:visible')).toHaveCount(0)
  }
})

test('the desktop panes move in sync as the notification toggle becomes a caret', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.goto('./dashboard.html#catalog')
  await page.setViewportSize({width: 1280, height: 920})
  await page.evaluate(() => document.fonts.ready)
  await page.addStyleTag({content: '.workspace { --nav-duration-ms:10000; }'})
  const bell = page.locator('.bell-button')
  const panel = page.locator('.inbox-panel')
  const primary = page.locator('.work-body')
  const start = await bell.boundingBox()
  const width = (await primary.boundingBox())!.width
  const tracks = page.locator('.bell-symbol, .bell-close, .work-body, .inbox-panel, .buy-grid, .buy-grid > article, .sourcing-header')
  for (const opening of [true, false]) {
    await bell.click()
    await expect.poll(() => panel.evaluate(el => el.getAnimations().length)).toBeGreaterThan(0)
    const durations = await tracks.evaluateAll(elements => elements.flatMap(el => el.getAnimations()).map(animation => {
      const duration = Number(animation.effect!.getTiming().duration)
      animation.pause()
      animation.currentTime = duration / 2
      return duration
    }))
    expect(new Set(durations).size).toBe(1)
    const grid = page.locator('.buy-grid')
    const rows = await grid.evaluate(node => {
      // Each card uses the same timeline as the panes, even when changing rows.
      const card = node.firstElementChild!
      const effect = card.getAnimations().map(a => a.effect as KeyframeEffect)
        .find(a => a.getKeyframes()[0].height)!
      const [from, to] = effect.getKeyframes().map(frame => parseFloat(String(frame.height)))
      const boxes = Array.from(node.children, child => child.getBoundingClientRect())
      const overlap = boxes.some((a, i) => boxes.slice(i + 1).some(b =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top))
      return {from, to, current: card.getBoundingClientRect().height, overlap}
    })
    expect(rows.overlap).toBe(false)
    expect(rows.current).toBeCloseTo((rows.from + rows.to) / 2, 0)
    await expect(panel).toHaveCSS('opacity', '0.5')
    await expect(bell.locator('.bell-symbol')).toHaveCSS('opacity', '0.5')
    await expect(bell.locator('.lucide-chevron-up')).toHaveCSS('opacity', '0.5')
    expect(await bell.boundingBox()).toEqual(start)
    const body = (await primary.boundingBox())!
    const side = (await panel.boundingBox())!
    const paneWidth = await panel.evaluate(el => parseFloat(getComputedStyle(el.firstElementChild!).width) + 2 * el.clientLeft)
    expect(side.y).toBeCloseTo((body.y + start!.y) / 2)
    expect(side.width).toBeCloseTo((paneWidth + start!.width) / 2, 1)
    expect(side.height).toBeCloseTo((body.height + start!.height) / 2, 1)
    expect(side.x + side.width).toBeCloseTo(start!.x + start!.width, 1)
    expect(width - body.width).toBeCloseTo((paneWidth + 8) / 2, 0)
    await tracks.evaluateAll(elements => elements.forEach(el => el.getAnimations().forEach(a => a.finish())))
    await expect(panel).toHaveCSS('opacity', opening ? '1' : '0')
    await expect(bell.locator('.bell-symbol')).toHaveCSS('opacity', opening ? '0' : '1')
    expect(await bell.boundingBox()).toEqual(start)
  }
})

test('desktop pane scrollbars keep content width stable as the panes grow, split and close', {tag:'@chromium-layout'}, async ({page}) => {
  await page.setViewportSize({width:1280, height:940})
  await page.emulateMedia({reducedMotion:'no-preference'})
  await seedNotices(page, 6)
  await page.goto('./dashboard.html#catalog')
  await page.locator('.sourcing-header').waitFor()
  const widths = await page.evaluate(async () => {
    await document.fonts.ready
    const samples = {inbox:new Set<number>(), agent:new Set<number>(), primary:new Set<number>()}
    const overflow = new Set<boolean>()
    function sample() {
      const inbox = document.querySelector('.inbox-panel .overlay-scroll')
      if (inbox) {
        samples.inbox.add(inbox.clientWidth)
        overflow.add(inbox.scrollHeight > inbox.clientHeight)
      }
      samples.agent.add(document.querySelector('.agent-panel .overlay-scroll')!.clientWidth)
      const primary = document.querySelector<HTMLElement>('.primary-scroll')!
      samples.primary.add(primary.offsetWidth - primary.clientWidth)
    }
    for (const selector of ['.bell-button', '.agent-button', '.agent-button', '.bell-button']) {
      document.querySelector<HTMLButtonElement>(selector)!.click()
      do {
        await new Promise(requestAnimationFrame)
        sample()
      } while (Array.from(document.querySelectorAll('.side-pane')).some(pane => pane.getAnimations().length))
    }
    return {overflow:overflow.size, widths:Object.values(samples).map(values => values.size)}
  })
  expect(widths.overflow).toBe(2)
  expect(widths.widths).toEqual([1, 1, 1])
})

test('desktop bell animates without replacing the current view and preserves filters', async ({page, browserName}) => {
  await seedNotices(page)
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.goto('./dashboard.html#orders')
  const search = page.getByLabel('Search orders')
  await search.fill('1041')
  const bell = page.locator('.bell-button')
  const panel = page.locator('.inbox-panel')
  await observeMotion(panel, 'transform')
  await observeMotion(bell.locator('.bell-close'), 'transform')
  await bell.click()
  await expect(panel).toHaveAttribute('data-motion-finished', 'transform')
  await expect(bell.locator('.bell-close')).toHaveAttribute('data-motion-finished', 'transform')
  await expect(page).toHaveURL(/#orders$/)
  const unread = panel.getByRole('button', {name: 'Unread only'})
  await unread.click()
  await panel.getByRole('button', {name: 'Mark all as read'}).click()
  await expect(panel.getByText('All caught up')).toBeVisible()
  await expect(bell.locator('i')).toHaveCount(0)
  await unread.click()
  await bell.click()
  await expect(panel).toBeHidden()
  await expect(search).toHaveValue('1041')
  await bell.press('Enter')
  await expect(unread).toBeFocused()
  const next = tabToNextControl(browserName)
  await page.keyboard.press(next)
  await expect(panel.getByLabel('Sort notifications')).toBeFocused()
  await page.keyboard.press(next)
  await expect(panel.getByLabel('Filter notifications')).toBeFocused()
  await page.keyboard.press(next)
  await expect(panel.locator('.notice-copy')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#orders\/REQ-1041$/)
  await expect(page.getByRole('heading', {name: 'Purchase order', exact:true})).toBeVisible()
})

for (const width of [1280, 900]) {
  test(`desktop sidebar navigation preserves the open notification pane at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 740})
    await seedNotices(page, 24)
    await page.goto('./dashboard.html#catalog')
    const bell = page.locator('.bell-button')
    const panel = page.locator('.inbox-panel')
    await bell.click()
    const unread = panel.getByRole('button', {name: 'Unread only'})
    await unread.click()
    const list = panel.locator('.overlay-scroll')
    await list.evaluate(el => el.scrollTop = 480)
    await expect(list).toHaveJSProperty('scrollTop', 480)
    const sidebar = page.getByRole('navigation', {name: width === 900 ? 'Workspace areas' : 'Primary navigation'})
    for (const name of ['Purchase orders', 'Supplier directory']) {
      await sidebar.getByRole('link', {name, exact: true}).click()
      await expect(page.getByRole('heading', {name, level: 1})).toBeVisible()
      await expect(bell).toHaveAttribute('aria-expanded', 'true')
      await expect(unread).toHaveAttribute('aria-pressed', 'true')
      await expect(list).toHaveJSProperty('scrollTop', 480)
    }
    await bell.click()
    await expect(panel).toBeHidden()
  })
}

for (const mobile of [true, false]) {
  test(`new notifications stack, dismiss and open live on ${mobile ? 'mobile' : 'desktop'}`, async ({browser, baseURL}) => {
    const context = await browser.newContext({hasTouch: mobile, reducedMotion: 'no-preference',
      viewport: {width: mobile ? 390 : 1280, height: 820}})
    const page = await context.newPage()
    try {
      await seedNotices(page)
      await page.goto(baseURL! + 'dashboard.html#catalog')
      const bell = page.locator('.bell-button')
      const cards = page.locator('.notification-card')
      const front = cards.and(page.locator('[data-position=front]'))
      const activate = (el: Locator) => mobile ? el.tap() : el.click()
      await activate(bell)
      await activate(page.getByRole('button', {name: 'Mark all as read'}))
      await expect(page.getByRole('button', {name: 'Mark all as read'})).toBeDisabled()
      await activate(bell)
      await expect(bell).toHaveAccessibleName('Notifications, 0 unread')
      await expect(page.locator('.inbox')).toBeHidden()
      // A separate tab writes the same local demo snapshot as the workflow service.
      const sender = await context.newPage()
      await sender.goto(baseURL! + 'dashboard.html')
      const send = (id: number, userId = 'ops') => sender.evaluate(({id, userId}) => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        state.notifications.unshift({id: 'test-' + id, userId, read: false, kind: 'order', orderId: 'REQ-1041',
          message: 'Update ' + id, createdAt: new Date(Date.UTC(2030, 0, 1, 0, id)).toISOString()})
        localStorage.setItem(key, JSON.stringify(state))
      }, {id, userId})
      await page.bringToFront()
      // The card now occupies the bell's hit area. Start away from it to check resting styles.
      if (!mobile) await page.mouse.move(200, 300)
      const search = page.getByLabel('Search materials')
      await search.focus()
      // Let the focus and ResizeObserver callbacks position the caret before measuring arrivals.
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      // Watch unrelated DOM and geometry through the entire arrival/dismiss cycle.
      const stable = await page.evaluateHandle(() => {
        const nodes = ['.work-body', '.sidebar', '.topbar', '.primary-scroll', '.view-bar', '#main-content', '.buy-card']
          .map(selector => document.querySelector<HTMLElement>(selector)!)
        const geometry = () => nodes.map(el => [el.offsetWidth, el.offsetHeight, el.offsetLeft, el.offsetTop, el.scrollTop])
        const initial = JSON.stringify(geometry())
        let disturbed = false
        const observer = new MutationObserver(records => {
          if (records.some(record => {
            const target = record.target as Element
            // Only the looping dot coordinates may change within the Agent control.
            if (record.attributeName === 'd' && target.matches('.agent-blob > path')) return false
            return !target.closest?.('.bell-button')
          })) disturbed = true
        })
        for (const node of nodes.slice(0, 2)) observer.observe(node, {subtree:true, childList:true, attributes:true, characterData:true})
        let frame = 0
        function sample() {
          if (initial !== JSON.stringify(geometry())) disturbed = true
          frame = requestAnimationFrame(sample)
        }
        sample()
        return () => {
          observer.disconnect()
          cancelAnimationFrame(frame)
          return !disturbed && nodes.every(node => node.isConnected)
        }
      })
      await send(0, 'finance')
      const bellBox = (await bell.boundingBox())!
      if (!mobile) await observeMotion(bell, 'opacity')
      await send(1)
      await expect(front).toContainText('Update 1')
      await expect(cards).toHaveCount(1)
      if (mobile) {
        await expect(bell).toHaveCSS('opacity', '1')
        const banner = (await front.boundingBox())!
        expect([banner.x, banner.y, banner.width]).toEqual([16, 16, page.viewportSize()!.width - 32])
        expect(await page.locator('.alert-surface').boundingBox()).toEqual(banner)
        await expect(front).toHaveCSS('transform', 'none')
        await expect(front.locator('.notification-dismiss')).toHaveCSS('opacity', '1')
        await expect(front.locator('.notification-dismiss')).toBeInViewport({ratio:1})
      } else {
        await expect(bell).toHaveAttribute('data-motion-finished', 'opacity')
        await expect(bell).toHaveCSS('opacity', '0')
        await expect(front).toHaveCSS('transform', 'none')
        const toast = (await front.boundingBox())!
        expect(toast.y).toBeCloseTo(bellBox.y)
        expect(toast.x + toast.width).toBeCloseTo(bellBox.x + bellBox.width)
      }
      const bannerSize = await front.evaluate(el => getComputedStyle(el).fontSize)
      const view = front.getByRole('button', {name:'View'})
      const restingView = await colors(view)
      await activate(front.getByText('Update 1'))
      await expect(page).toHaveURL(/#catalog$/)
      await expect(bell).toHaveAccessibleName('Notifications, 1 unread')
      expect(await colors(view)).toEqual(restingView)
      if (mobile) {
        await activate(front.locator('.notification-dismiss'))
        await expect(cards).toHaveCount(0)
        await expect(bell).toHaveAccessibleName('Notifications, 1 unread')
      } else {
        await view.hover()
        expect((await colors(view)).ink).toBe(restingView.ink)
        expect((await colors(view)).fill).not.toBe(restingView.fill)
        await page.mouse.move(200, 300)
      }
      await send(2)
      await expect(front).toContainText('Update 2')
      await send(3)
      await expect(front).toContainText('Update 3')
      await expect(cards).toHaveCount(mobile ? 1 : 2)
      if (!mobile) {
        const close = front.getByRole('button', {name: 'Dismiss notification'})
        await expect(close).toHaveCSS('opacity', '0')
        await front.hover()
        await expect(close).toHaveCSS('opacity', '1')
        const restingClose = await colors(close)
        await close.hover()
        expect((await colors(close)).ink).toBe(restingClose.ink)
        expect((await colors(close)).fill).not.toBe(restingClose.fill)
        await close.click()
        await expect(front).toContainText('Update 2')
        await expect(bell).toHaveCSS('opacity', '0')
        await observeMotion(bell, 'opacity')
        await expect(bell).toHaveAccessibleName('Notifications, 3 unread')
      }
      expect(await stable.evaluate(check => check())).toBe(true)
      await expect(search).toBeFocused()
      await activate(view)
      await expect(page).toHaveURL(/#orders\/REQ-1041$/)
      await expect(bell).toHaveAccessibleName('Notifications, 2 unread')
      await expect(cards).toHaveCount(0)
      if (!mobile) await expect(bell).toHaveAttribute('data-motion-finished', 'opacity')
      await expect(bell).toHaveCSS('opacity', '1')
      await activate(bell)
      const rows = page.locator('.notice-list article')
      const prior = rows.filter({hasText:'Update 3'})
      await expect(prior).toBeVisible()
      await observeMotion(prior, 'transform')
      await send(4)
      await expect(rows.first()).toContainText('Update 4')
      await expect(page.locator('.inbox-count')).toHaveText('3')
      await expect(rows.getByRole('img', {name:'Unread'})).toHaveCount(3)
      await expect(rows.getByText(/^(Mark read|Read)$/)).toHaveCount(0)
      await expect(rows.first().locator('strong')).toHaveCSS('font-size', bannerSize)
      await expect(page.locator('.inbox-count')).toHaveCSS('font-size', bannerSize)
      await expect(prior).toHaveAttribute('data-motion-finished', 'transform')
      await expect(cards).toHaveCount(0)
      await activate(bell)
      await expect(page.locator('.inbox')).toBeHidden()
      await expect(cards).toHaveCount(0)
      await page.emulateMedia({reducedMotion:'reduce'})
      if (!mobile) await page.mouse.move(200, 300)
      await send(5)
      await expect(front).toContainText('Update 5')
      await expect(bell).toHaveCSS('opacity', mobile ? '1' : '0')
      await expect(front).toHaveCSS('transform', 'none')
      await expect(cards).toHaveCount(0, {timeout: 7500})
      await expect(bell).toHaveCSS('opacity', '1')
      await expect(bell).toHaveAccessibleName('Notifications, 4 unread')
      if (mobile) await activate(page.getByRole('button', {name:'Open navigation'}))
      await activate(page.locator('.rail-profile'))
      const account = page.locator('.account-menu')
      await expect(account).toBeVisible()
      await send(6)
      await expect(front).toContainText('Update 6')
      if (!mobile) await front.hover()
      await activate(front.locator('.notification-dismiss'))
      await expect(cards).toHaveCount(0)
      await expect(account).toBeVisible()
      await page.reload()
      await expect(bell).toHaveAccessibleName('Notifications, 5 unread')
      await expect(cards).toHaveCount(0)
    } finally {
      await context.close()
    }
  })

  test(`notification tools combine unread, sorting and type filters on ${mobile ? 'mobile' : 'desktop'}`, async ({page}) => {
    await seedNotices(page)
    await page.setViewportSize({width: mobile ? 320 : 1280, height: 740})
    await page.emulateMedia({reducedMotion: 'reduce', colorScheme: 'dark'})
    await page.goto('./dashboard.html#orders')
    const bell = page.locator('.bell-button')
    await bell.click()
    const count = page.locator('.inbox-count')
    await expect(count).toHaveText('1')
    await checkPillPadding(count)
    const badge = await count.evaluate(el => {
      const circle = el.getBoundingClientRect()
      const number = el.querySelector('span')!.getBoundingClientRect()
      const title = el.closest('.inbox-title')!.querySelector('h1 span, h2 span')!.getBoundingClientRect()
      const centerY = (box: DOMRect) => (box.top + box.bottom) / 2
      return {
        diameterDifference: Math.abs(circle.width - circle.height),
        numberX: Math.abs((number.left + number.right - circle.left - circle.right) / 2),
        numberY: Math.abs(centerY(number) - centerY(circle)),
        titleY: Math.abs(centerY(title) - centerY(circle)),
      }
    })
    expect(badge.diameterDifference).toBeLessThan(.5)
    expect(badge.numberX).toBeLessThan(.5)
    expect(badge.numberY).toBeLessThan(.5)
    expect(badge.titleY).toBeLessThan(.5)
    const mark = page.getByRole('button', {name: 'Mark all as read'})
    await expect(mark).toBeEnabled()
    await expect(mark.locator('svg')).toBeVisible()
    await expect(mark).toHaveText('')
    await expect(page.locator('.inbox-tools [aria-label="Unread only"] + button')).toHaveAccessibleName('Mark all as read')
    await mark.click()
    await expect(mark).toBeDisabled()
    await expect(count).toHaveCount(0)
    await expect(page.locator('.notice-list [aria-label="Unread"]')).toHaveCount(0)
    await page.evaluate(() => {
      const key = 'forgeworks.procurement.v1'
      const state = JSON.parse(localStorage.getItem(key)!)
      state.notifications.push({id: 'account-test', kind: 'profile', userId: 'ops', read: false,
        message: 'Account updated', createdAt: '2026-12-10T14:10:00Z'})
      localStorage.setItem(key, JSON.stringify(state))
    })
    await page.reload()
    if (!mobile) await bell.click()
    const inbox = page.locator(mobile ? '#main-content' : '.inbox-panel')
    await expect(inbox.getByRole('checkbox')).toHaveCount(0)
    const unread = inbox.getByRole('button', {name: 'Unread only'})
    const sort = inbox.getByLabel('Sort notifications')
    const filter = inbox.getByLabel('Filter notifications')
    const messages = inbox.locator('.notice-copy strong')
    const order = 'PO-1041 has shipped.'
    await expect(messages).toHaveText(['Account updated', order])
    const readCard = inbox.locator('article[data-read=true]')
    await expect(readCard.locator('.notice-copy')).toHaveCSS('opacity', '1')
    await expect(inbox.locator('article[data-read=false] .notice-copy')).toHaveCSS('opacity', '1')
    const rest = (await colors(readCard)).fill
    await readCard.hover()
    expect((await colors(readCard)).fill === rest).toBe(mobile)
    if (await hasPicker(page)) {
      await sort.click()
      if (mobile) await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden')
      await page.keyboard.press('Escape')
    }
    await expect(inbox).toBeVisible()
    if (mobile) await expect(page.locator('html')).toHaveCSS('overflow-y', 'auto')
    await sort.selectOption('oldest')
    await expect(messages).toHaveText([order, 'Account updated'])
    await filter.selectOption('order')
    await expect(messages).toHaveText([order])
    const resting = await colors(unread)
    await unread.hover()
    const highlight = {fill: darkDropdown.surface, ink: 'rgb(255, 255, 255)'}
    expect(await colors(unread)).toEqual(mobile ? resting : highlight)
    await unread.click()
    await page.mouse.move(0, 0)
    await expect(unread).toHaveAttribute('aria-pressed', 'true')
    expect(await colors(unread)).toEqual(highlight)
    await expect(messages).toHaveCount(0)
    await inbox.getByRole('button', {name: 'Show all notifications'}).click()
    await expect(unread).toHaveAttribute('aria-pressed', 'false')
    await expect(filter).toHaveValue('all')
    await expect(messages).toHaveText([order, 'Account updated'])
    await unread.click()
    await expect(messages).toHaveText(['Account updated'])
    await filter.selectOption('profile')
    await expect(messages).toHaveText(['Account updated'])
  })

  test(`notification cards open the relevant record on ${mobile ? 'mobile' : 'desktop'}`, async ({browser, baseURL}) => {
    const page = await browser.newPage({hasTouch: mobile, reducedMotion: 'reduce',
      viewport: mobile ? {width: 390, height: 740} : {width: 1280, height: 820}})
    try {
      await seedNotices(page)
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'finance'))
      await page.goto(baseURL! + 'dashboard.html')
      const bell = page.locator('.bell-button')
      const activate = (el: Locator) => mobile ? el.tap() : el.click()
      await activate(bell)
      const first = page.locator('.notice-list article').first()
      await expect(first.getByRole('img', {name:'Unread'})).toBeVisible()
      await expect(first.getByText('View', {exact:true})).toHaveCount(0)
      await activate(first.locator('strong'))
      await expect(page).toHaveURL(/#approvals\/REQ-1043$/)
      await expect(page.getByRole('button', {name: /Awaiting review/})).toHaveAttribute('aria-pressed', 'true')
      const approval = page.locator('.mg-approvals article').first()
      await expect(approval).toContainText('REQ-1043')
      await expect(approval).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(bell).toHaveAccessibleName('Notifications, 0 unread')
      await page.evaluate(() => {
        const key = 'forgeworks.procurement.v1'
        const state = JSON.parse(localStorage.getItem(key)!)
        const notice = state.notifications.find((item: {userId: string}) => item.userId === 'finance')
        // Exercise migration of previously saved notifications, including an already reviewed request.
        delete notice.kind
        notice.orderId = 'REQ-1042'
        notice.message = 'REQ-1042 is ready for finance review.'
        state.financing.push({id: 'FIN-201', lenderId: 'foundry-bank', amountCents: 120000,
          purpose: 'Inventory', requestedBy: 'finance', createdAt: notice.createdAt, status: 'requested'})
        state.notifications.push(
          {...notice, id: 'finance-test', orderId: undefined, message: 'FIN-201 financing request was recorded in the demo.'},
          {...notice, id: 'account-test', orderId: undefined, message: 'Your workspace permissions have been updated.'})
        localStorage.setItem(key, JSON.stringify(state))
      })
      await page.reload()
      for (const text of ['REQ-1042', 'FIN-201', 'permissions']) {
        await activate(bell)
        await activate(page.locator('.notice-list article').filter({hasText: text}))
        if (text === 'REQ-1042') {
          await expect(page.getByRole('button', {name: /Decision history/})).toHaveAttribute('aria-pressed', 'true')
          await expect(approval).toContainText('REQ-1042')
          await expect(approval).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
        } else if (text === 'FIN-201') {
          await expect(page.getByRole('button', {name: 'Financing', exact: true})).toHaveAttribute('aria-pressed', 'true')
          const financing = page.locator('.mg-scroll tr[aria-current]')
          await expect(financing).toContainText('FIN-201')
          await expect(financing).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
        } else {
          await expect(page.getByRole('dialog').getByRole('heading', {name: 'Profile', exact: true})).toBeVisible()
        }
      }
    } finally { await page.close() }
  })
}

test.describe('mobile sidebar navigation', () => {
  test.use({hasTouch: true, viewport: {width: 390, height: 844}})
  test('the edge-to-edge drawer locks the page and dismisses on outside tap, X or Escape', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'})
    await page.goto('./dashboard.html#catalog')
    const menu = page.locator('.mobile-toggle')
    const drawer = page.locator('.sidebar')
    const scroll = page.locator('html:has(.work-body)')
    const grid = menu.locator('.menu-icon')
    await expect(grid.locator('svg rect[rx]')).toHaveCount(4)
    const name = menu.locator('.workspace-name')
    await expect(menu).toHaveAccessibleName('Open navigation for Demo Workspace')
    await page.evaluate(() => document.fonts.ready)
    const closedPosition = await name.boundingBox()
    expect(closedPosition!.height).toBeGreaterThanOrEqual(14)
    await scroll.evaluate(el => el.scrollTop = 160)
    const position = await scroll.evaluate(el => el.scrollTop)
    expect(position).toBeGreaterThan(0)
    await menu.tap()
    const close = drawer.getByRole('button', {name: 'Close navigation'})
    await expect(close).toBeFocused()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('.topbar')).toHaveAttribute('inert', '')
    await expect(page.locator('.view-bar')).toHaveAttribute('inert', '')
    await expect(drawer).toHaveCSS('border-width', '0px 1px 0px 0px')
    await expect(drawer).toHaveCSS('border-right-style', 'solid')
    await expect(drawer).toHaveCSS('border-right-color', await page.locator('.buy-card').first().evaluate(el => getComputedStyle(el).borderRightColor))
    await expect(drawer).toHaveCSS('border-radius', '0px')
    await expect(page.locator('.work-body > .primary-scroll')).toHaveAttribute('inert', '')
    await expect(scroll).toHaveCSS('overflow-y', 'hidden')
    await expect(page.locator('.side-scrim')).toHaveCSS('touch-action', 'none')
    await page.mouse.move(370, 500)
    await page.mouse.wheel(0, 500)
    await page.touchscreen.tap(370, 500)
    await expect(drawer).toBeHidden()
    await expect(grid).toHaveCSS('opacity', '1')
    await expect(name).toBeVisible()
    expect(await name.boundingBox()).toEqual(closedPosition)
    await expect(scroll).toHaveCSS('overflow-y', 'auto')
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(position)
    await menu.tap()
    await close.tap()
    await expect(menu).toBeFocused()
    await expect(drawer).toBeHidden()
    await menu.press('Enter')
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()
    await expect(drawer).toBeHidden()
  })

  test('the open drawer contains wheel input and stops residual document scrolling', async ({page}) => {
    await page.setViewportSize({width: 390, height: 280})
    await page.goto('./dashboard.html#catalog')
    const menu = page.locator('.mobile-toggle')
    const panel = page.locator('.sidebar .nav-panel')
    await page.evaluate(() => window.scrollTo(0, 180))
    await menu.press('Enter')
    await expect(page.locator('.menu-close')).toBeFocused()
    await expect(panel).toBeInViewport({ratio: 1})
    await page.mouse.move(160, 132)
    await page.mouse.wheel(0, 180)
    await expect.poll(() => panel.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    await page.mouse.move(365, 132)
    await page.mouse.wheel(0, -180)
    // Simulate a pending browser scroll that started before the drawer opened.
    await page.evaluate(() => window.scrollTo(0, 75))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(180)
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()
    await expect(page.locator('.sidebar')).toBeHidden()
    expect(await page.evaluate(() => window.scrollY)).toBe(180)
    await page.mouse.wheel(0, 100)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(180)
  })

  test('touch highlights the card action and account ring until cancellation', {tag:'@cdp'}, async ({page, context}) => {
    await page.goto('./dashboard.html#catalog')
    const touch = await context.newCDPSession(page)
    const press = async (target: Locator) => {
      await target.scrollIntoViewIfNeeded()
      const {x,y,width,height} = (await target.boundingBox())!
      await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:x+width/2, y:y+height/2}]})
    }
    const cancel = () => touch.send('Input.dispatchTouchEvent', {type:'touchCancel', touchPoints:[]})
    const card = page.locator('.buy-card').first()
    const action = card.locator('.buy-compare')
    for (const colorScheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme})
      const resting = await colors(action)
      await press(card)
      await expect(action).toHaveCSS('color',colorScheme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
      await cancel()
      await expect(action).toHaveCSS('color',resting.ink)
    }
    await page.locator('.mobile-toggle').tap()
    const avatar = page.locator('.rail-profile')
    const ring = avatar.locator('.account-ring circle')
    await press(avatar)
    await expect(ring).toHaveCSS('opacity','1')
    await cancel()
    await expect(ring).toHaveCSS('opacity','0')
    await expect(avatar).toHaveAttribute('aria-expanded','false')
  })

  test('a touch stretches the switch inward until release or cancellation', {tag:'@cdp'}, async ({page, context}) => {
    await page.emulateMedia({reducedMotion:'reduce'})
    await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
    await page.goto('./dashboard.html')
    await page.locator('.mobile-toggle').tap()
    await openUsers(page)
    await page.getByRole('button', {name:'Edit permissions for Alex Morgan'}).tap()
    const input = page.getByRole('switch', {name:'Request materials'})
    await input.scrollIntoViewIfNeeded()
    const dot = page.locator('.setting-switch-track:has(input[role=switch])').filter({has:input}).locator('.setting-switch-dot')
    const touch = await context.newCDPSession(page)
    for (const type of ['touchEnd', 'touchCancel'] as const) {
      const track = (await input.boundingBox())!
      const on = await input.isChecked()
      await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[
        {x:track.x + track.width / 2, y:track.y + track.height / 2},
      ]})
      await expect.poll(async () => (await dot.boundingBox())?.width).toBe(20)
      expect(track).toMatchObject({width:44, height:24})
      expect((await dot.boundingBox())!.y - track.y).toBeCloseTo(3)
      await checkSwitchPill(dot, true)
      const box = (await dot.boundingBox())!
      expect(on ? track.x + track.width - box.x - box.width : box.x - track.x).toBeCloseTo(3)
      expect(await input.boundingBox()).toEqual(track)
      await touch.send('Input.dispatchTouchEvent', {type, touchPoints:[]})
      await expect.poll(async () => (await dot.boundingBox())?.width).toBe(18)
      await expect(input).toBeChecked({checked: type === 'touchEnd' ? !on : on})
    }
  })

  test('swiping the drawer keeps the view still and the footer clear of the fade', {tag:'@cdp'}, async ({page, context}) => {
    await page.setViewportSize({width: 640, height: 220})
    await page.emulateMedia({reducedMotion: 'reduce'})
    await page.goto('./dashboard.html#catalog')
    const primary = page.locator('html:has(.work-body)')
    const panel = page.locator('.sidebar .nav-panel')
    const account = page.locator('.rail-profile')
    await primary.evaluate(el => el.scrollTop = 120)
    await page.locator('.mobile-toggle').tap()
    await expect(page.locator('.work-body > .primary-scroll')).toHaveCSS('touch-action', 'none')
    await expect(panel).toHaveCSS('overscroll-behavior-y', 'none')
    const touch = await context.newCDPSession(page)
    const swipe = async (from: number, to: number, x = 140) => {
      await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: from}]})
      for (let step = 1; step <= 5; step++) {
        const y = from + (to - from) * step / 5
        await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y}]})
      }
      await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []})
      expect(await primary.evaluate(el => el.scrollTop)).toBe(120)
    }
    const {top, bottom, limit} = await panel.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return {top:rect.top + 8, bottom:rect.bottom - 8, limit:el.scrollHeight - el.clientHeight}
    })
    expect(limit).toBeGreaterThan(0)
    for (const [from, to, target] of [[bottom, top, limit], [top, bottom, 0]]) {
      // A short landscape swipe may need several passes, depending on fling velocity.
      await expect.poll(async () => {
        await swipe(from, to)
        return panel.evaluate(el => el.scrollTop)
      }).toBe(target)
      await swipe(from, to)
    }
    await swipe(195, 85)
    await swipe(25, 160)
    await swipe(170, 30, 480)
    await swipe(30, 170, 480)
    await account.tap()
    await expect(account).toHaveAttribute('aria-expanded', 'true')
    await expect(account).toHaveAttribute('data-presence', 'available')
    await expect(account.locator('.account-ring circle')).toHaveCSS('opacity', '1')
    const fadeEnd = await panel.evaluate(el => el.getBoundingClientRect().bottom)
    for (const icon of [account, page.locator('.guide-link')]) {
      expect((await icon.boundingBox())!.y - fadeEnd).toBeGreaterThanOrEqual(3)
    }
    expect(await primary.evaluate(el => el.scrollTop)).toBe(120)
    expect(await page.evaluate(() => window.scrollY)).toBe(120)
  })

  test('the account menu locks scrolling while settings and the guide use and restore the document', async ({page}) => {
    await page.setViewportSize({width: 640, height: 220})
    await page.emulateMedia({reducedMotion: 'reduce'})
    await page.goto('./dashboard.html#catalog')
    const primary = page.locator('html:has(.work-body)')
    const panel = page.locator('.sidebar .nav-panel')
    const toggle = page.locator('.mobile-toggle')
    const account = page.locator('.rail-profile')
    await primary.evaluate(el => el.scrollTop = 120)
    await toggle.tap()
    await account.tap()
    await expect(panel).toHaveCSS('overflow-y', 'hidden')
    await expect(primary).toHaveCSS('overflow-y', 'hidden')
    await page.mouse.move(36, 80)
    await page.mouse.wheel(0, 250)
    await page.getByRole('menuitem', {name: /^Settings$/}).tap()

    const settings = page.getByRole('dialog', {name: 'Settings'})
    await settings.getByRole('button', {name: 'Security & access', exact: true}).tap()
    const content = settings.locator('.settings-panel')
    await expect(primary).toHaveCSS('overflow-y', 'auto')
    await expect(primary).toHaveJSProperty('scrollTop', 0)
    await page.mouse.move(300, 150)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(content).toHaveJSProperty('scrollTop', 0)
    await expect(settings.locator('.settings-toolbar')).toBeInViewport({ratio: 1})
    await settings.getByRole('button', {name:'Back to Settings'}).tap()
    await settings.getByRole('button', {name: 'Back to workspace'}).tap()
    await expect(primary).toHaveJSProperty('scrollTop', 120)
    await expect(primary).toHaveCSS('overflow-y', 'hidden')

    await page.locator('.guide-link').tap()
    const guide = page.locator('#main-content')
    await expect(guide.getByRole('heading', {name:'Demo guide', level:1})).toBeVisible()
    await expect(primary).toHaveCSS('overflow-y', 'auto')
    await page.mouse.move(300, 150)
    await page.mouse.wheel(0, 200)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(guide).toHaveJSProperty('scrollTop', 0)
    await expect(page.locator('.topbar')).toBeInViewport({ratio:1})
    await toggle.tap()
    await account.tap()
    await expect(primary).toHaveCSS('overflow-y', 'hidden')
    await page.keyboard.press('Escape')
    await page.locator('.menu-close').tap()
    await expect(primary).toHaveCSS('overflow-y', 'auto')

    await page.goBack()
    await expect(primary).toHaveCSS('overflow-y', 'auto')
    await expect.poll(() => primary.evaluate(el => el.scrollTop)).toBe(120)
  })

  test('scrolling outside the order status picker keeps the page in place until dismissal', async ({page}) => {
    await page.setViewportSize({width: 390, height: 440})
    await page.emulateMedia({reducedMotion: 'reduce'})
    await page.goto('./dashboard.html#orders')
    const primary = page.locator('html:has(.work-body)')
    const status = page.getByLabel('Filter orders by status')
    await primary.evaluate(el => el.scrollTop = 60)
    const position = await primary.evaluate(el => el.scrollTop)
    expect(position).toBeGreaterThan(0)
    if (!await hasPicker(page)) {
      await status.selectOption(await status.inputValue())
      expect(await primary.evaluate(el => el.scrollTop)).toBe(position)
      return
    }
    await status.tap()
    await expect(primary).toHaveCSS('overflow-y', 'hidden')
    // Stay well clear of the picker and the mobile browser’s touch hit slop.
    const outside = await status.locator('option').last().evaluate(option => {
      const bounds = option.getBoundingClientRect()
      return {x:(bounds.right + innerWidth) / 2, y:bounds.top + bounds.height / 2}
    })
    await page.mouse.move(outside.x, outside.y)
    await page.mouse.wheel(0, -200)
    await page.touchscreen.tap(outside.x, outside.y)
    await expect(primary).toHaveCSS('overflow-y', 'auto')
    await expect(page).toHaveURL(/#orders$/)
    await expect(status).toHaveValue('')
    await expect(page.locator('.buy-orders-grid')).toHaveCSS('pointer-events', 'auto')
    expect(await primary.evaluate(el => el.scrollTop)).toBe(position)
    await page.mouse.wheel(0, -200)
    await expect.poll(() => primary.evaluate(el => el.scrollTop)).toBe(0)
    const first = page.locator('.buy-order-row').first()
    const href = await first.getAttribute('href')
    await first.tap()
    await expect.poll(() => page.evaluate(() => location.hash)).toBe(href)
  })

  test('mobile notifications restore the pinned controls and page in the same frame', async ({page}) => {
    await seedNotices(page, 10)
    await page.emulateMedia({reducedMotion: 'no-preference'})
    await page.setViewportSize({width: 360, height: 410})
    await page.goto('./dashboard.html#catalog')
    await page.addStyleTag({content: '.workspace { --nav-duration-ms:10000; }'})
    await page.evaluate(() => document.fonts.ready)
    const bell = page.locator('.bell-button')
    const tabs = page.locator('.view-strip')
    const frame = (at: number) => page.evaluate(fraction => {
      for (const el of document.querySelectorAll('.bell-symbol, .bell-close, .primary-scroll > main, .view-bar > .content-column')) {
        for (const animation of el.getAnimations()) {
          animation.pause()
          animation.currentTime = Number(animation.effect!.getTiming().duration) * fraction
        }
      }
      const header = document.querySelector('.topbar')!.getBoundingClientRect()
      const strip = document.querySelector('.view-strip')!
      return {
        top: header.top, bottom: header.bottom, scroll: window.scrollY,
        body: Number(getComputedStyle(document.querySelector('#main-content')!).opacity),
        tabs: Number(getComputedStyle(strip.parentElement!).opacity),
        strip: strip.getBoundingClientRect().top, left: strip.scrollLeft,
      }
    }, at)
    await tabs.evaluate(el => { el.scrollLeft = 80; window.scrollTo(0, 280) })
    const start = await frame(0)
    expect(start.left).toBeGreaterThan(0)
    expect(start.scroll).toBe(280)
    // Subscribe before opening the inbox so the outgoing page is sampled
    // before its route handler restores the catalog.
    const outgoing = await page.evaluateHandle(() => {
      const positions: number[] = []
      window.addEventListener('hashchange', () => positions.push(window.scrollY), {once:true, capture:true})
      return positions
    })
    await bell.tap()
    expect(await frame(.5)).toMatchObject({top: 0, bottom: start.bottom, scroll: 0, body: .5})
    await page.evaluate(() => window.scrollTo(0, 170))
    await bell.tap()
    await expect(tabs).toBeVisible()
    expect(await outgoing.jsonValue()).toEqual([170])
    for (const progress of [0, .25, .5, .9]) {
      const current = await frame(progress)
      expect(current).toMatchObject({top: 0, bottom: start.bottom, strip: start.bottom, scroll: 280, left: start.left})
      expect(current.tabs).toBeCloseTo(current.body)
      expect(current.body).toBeLessThan(1)
    }
    await page.emulateMedia({reducedMotion:'reduce'})
    await expect(page.locator('#main-content')).toHaveCSS('opacity', '1')
    await expect(tabs.locator('..')).toHaveCSS('opacity', '1')
  })

  test('tapping the bell again restores the selected mobile pill, filters and scroll depth', async ({page}) => {
    // Leave room to scroll even when the filter matches just one material.
    await page.setViewportSize({width: 390, height: 340})
    await page.goto('./dashboard.html#catalog')
    const primary = page.locator('html:has(.work-body)')
    const bell = page.locator('.bell-button')
    const pill = page.getByRole('button', {name: 'Aluminum', exact: true})
    await pill.tap()
    const search = page.getByLabel('Search materials')
    await search.fill('plate')
    await primary.evaluate(el => el.scrollTop = 135)
    await expect(primary).toHaveJSProperty('scrollTop', 135)
    for (let i = 0; i < 2; i++) {
      await bell.tap()
      await expect(page).toHaveURL(/#inbox$/)
      await expect(bell).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(page.getByRole('heading', {name: 'Notifications', exact: true})).toBeVisible()
      await expect(pill).toBeHidden()
      await bell.tap()
      await expect(page).toHaveURL(/#catalog$/)
      await expect(pill).toHaveAttribute('aria-pressed', 'true')
      await expect(search).toHaveValue('plate')
      await expect(primary).toHaveJSProperty('scrollTop', 135)
    }
    await page.goto('./dashboard.html#guide')
    const guide = page.locator('#main-content')
    await expect(guide.getByRole('heading', {name:'Demo guide',level:1})).toBeVisible()
    await primary.evaluate(el => el.scrollTop = 105)
    await bell.tap()
    await expect(bell).toHaveAccessibleName('Close notifications')
    await bell.tap()
    await expect(page).toHaveURL(/#guide$/)
    await expect(primary).toHaveJSProperty('scrollTop', 105)
  })

  test('notification tools clear touch highlights after toggling off and keep the inbox locked during selection', async ({page}) => {
    await seedNotices(page)
    await page.setViewportSize({width: 320, height: 630})
    await page.goto('./dashboard.html#orders')
    await page.locator('.bell-button').tap()
    const inbox = page.locator('#main-content')
    const unread = inbox.getByRole('button', {name: 'Unread only'})
    const resting = await colors(unread)
    await unread.tap()
    await expect(unread).toHaveAttribute('aria-pressed', 'true')
    expect((await colors(unread)).fill).not.toBe(resting.fill)
    await unread.tap()
    await expect(unread).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => colors(unread)).toEqual(resting)
    const filter = inbox.getByLabel('Filter notifications')
    if (await hasPicker(page)) {
      await filter.tap()
      await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden')
      await filter.locator('option[value="profile"]').tap()
    } else await filter.selectOption('profile')
    await expect(page.locator('html')).toHaveCSS('overflow-y', 'auto')
    await expect(inbox.getByText('No matching notifications')).toBeVisible()
    await inbox.getByRole('button', {name: 'Show all notifications'}).tap()
    await expect(inbox.locator('.notice-copy')).toBeVisible()
  })

  test('notifications scroll with the browser and Back restores the primary view', async ({page}) => {
    await seedNotices(page, 6)
    await page.setViewportSize({width: 640, height: 220})
    await page.emulateMedia({reducedMotion: 'reduce'})
    await page.goto('./dashboard.html#catalog')
    const primary = page.locator('html:has(.work-body)')
    await primary.evaluate(el => el.scrollTop = 120)
    await page.locator('.bell-button').tap()
    await expect(page.getByRole('heading', {name: 'Notifications', exact: true})).toBeVisible()
    const inbox = page.locator('#main-content')
    await expect(primary).toHaveCSS('overflow-y', 'auto')
    await expect(primary).toHaveJSProperty('scrollTop', 0)
    await page.mouse.move(300, 150)
    await page.mouse.wheel(0, 400)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(inbox).toHaveJSProperty('scrollTop', 0)
    await expect(page.locator('.topbar')).toBeInViewport({ratio:1})
    const toggle = page.locator('.mobile-toggle')
    await toggle.tap()
    await expect(primary).toHaveCSS('overflow-y', 'hidden')
    await page.locator('.menu-close').tap()
    await expect(primary).toHaveCSS('overflow-y', 'auto')
    await page.goBack()
    await expect(primary).toHaveCSS('overflow-y', 'auto')
    await expect.poll(() => primary.evaluate(el => el.scrollTop)).toBe(120)
  })

  test('mobile profile photos fill the same circular frame as initials', async ({page}) => {
    await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1', 'admin'))
    await page.emulateMedia({colorScheme:'dark'})
    await page.setViewportSize({width:320, height:740})
    await page.goto('./dashboard.html')
    await page.getByRole('button', {name: 'Open navigation'}).tap()
    await page.locator('.rail-profile').tap()
    await page.getByRole('menuitem', {name: /^Settings$/}).tap()
    const settings = page.getByRole('dialog', {name: 'Settings'})
    await settings.getByRole('button', {name: 'Profile', exact: true}).tap()
    const frame = settings.locator('.photo-controls .avatar')
    const png = await frame.screenshot()
    const upload = settings.getByRole('button', {name: 'Upload photo'})
    await expect(upload).toHaveCSS('height', '44px')
    await expect(upload.locator('svg')).toHaveCSS('opacity', '1')
    const chooser = page.waitForEvent('filechooser')
    await upload.tap()
    await (await chooser).setFiles({name: 'sample.png', mimeType: 'image/png', buffer: png})
    await expect(settings.getByRole('button', {name: 'Change photo'}).locator('svg')).toHaveCSS('opacity', '1')
    await checkMobileSettingsRow(settings.locator('.setting-toggle-row:has(.photo-controls)'), true)
    for (const item of [frame, frame.locator('img')]) {
      await expect(item).toHaveCSS('width', '36px')
      await expect(item).toHaveCSS('height', '36px')
      await expect(item).toHaveCSS('border-radius', '50%')
    }
    const phone = settings.getByLabel('Phone number')
    await phone.tap()
    await page.keyboard.insertText('51355501')
    await expect(phone).toHaveValue('513 555 01')
    await expect(phone).toHaveAccessibleDescription('Please enter a valid phone number.')
    await expect(settings.getByRole('button', {name: 'Save changes'})).toBeDisabled()
    await page.keyboard.insertText('10')
    await expect(phone).toHaveValue('513 555 0110')
    await expect(settings.getByRole('alert')).toHaveCount(0)
    await expect(settings.getByRole('button', {name: 'Save changes'})).toBeEnabled()
    await checkMobileSettingsRow(settings.locator('.setting-toggle-row:has(.profile-phone)'))
  })

  test('only the same profile can resume the catalog scroll position after switching users', async ({page}) => {
    await page.goto('./dashboard.html')
    const root = page.locator('html')
    await expect(page.locator('.buy-card').first()).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 180))
    await expect(root).toHaveJSProperty('scrollTop', 180)
    // The first selection makes the default route explicit. The next user's home has the same URL.
    for (const name of ['Alex Morgan', 'Kevin McCarthy']) {
      await page.locator('.mobile-toggle').tap()
      await switchUser(page, name)
      await expect(page.getByRole('menu')).toHaveCount(0)
      await expect(page).toHaveURL(/#catalog$/)
      await expect(root).toHaveJSProperty('scrollTop', name === 'Alex Morgan' ? 180 : 0)
    }
  })

  test('full-screen settings return to the same view and open drawer', async ({page}) => {
    await page.setViewportSize({width: 393, height: 852})
    await page.goto('./dashboard.html#catalog/al-plate')
    const scroll = page.locator('html:has(.work-body)')
    const position = await scroll.evaluate(el => {
      el.scrollTop = 140
      return el.scrollTop
    })
    expect(position).toBeGreaterThan(0)
    await page.getByRole('button', {name: 'Open navigation'}).tap()
    const drawer = page.locator('.sidebar')
    await expect(drawer).toHaveCSS('width', '320px')
    await expect(drawer.locator('.nav-link').first()).toHaveCSS('font-size', '14px')
    await page.locator('.rail-profile').tap()
    await page.getByRole('menuitem', {name: /^Settings$/}).tap()
    const settings = page.getByRole('dialog', {name: 'Settings'})
    await expect(settings).toHaveCSS('border-radius', '0px')
    await settings.getByRole('button', {name:'General', exact:true}).tap()
    for (const viewport of [{width: 393, height: 852}, {width: 760, height: 390}]) {
      await page.setViewportSize(viewport)
      await expect.poll(() => settings.boundingBox()).toEqual({x: 0, y: 0, ...viewport})
      await expect(settings.getByRole('heading', {name: 'General'})).toBeVisible()
      await expect(settings.locator('.settings-panel')).toBeInViewport()
    }
    await page.setViewportSize({width: 393, height: 852})
    await settings.getByRole('button', {name:'Back to Settings'}).tap()
    await settings.getByRole('button', {name: 'Back to workspace'}).tap()
    await expect(settings).toHaveCount(0)
    await expect(drawer).toBeInViewport({ratio: 1})
    await expect(page.locator('.work-body > .primary-scroll')).toHaveAttribute('inert', '')
    await expect(page).toHaveURL(/#catalog\/al-plate$/)
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(position)
    await openSettings(page)
    await settings.getByRole('button', {name: 'Back to workspace'}).tap()
    await expect(settings).toHaveCount(0)
    await expect(drawer).toBeInViewport({ratio: 1})
  })

  test('mobile focus leaves borders unchanged and never opens tooltips', async ({page}) => {
    await page.clock.install({time: new Date('2026-01-01T12:00:00Z')})
    await page.goto('./dashboard.html#catalog')
    const bell = page.locator('.bell-button')
    await bell.hover()
    await bell.focus()
    await page.clock.fastForward(1000)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await expect(bell).toHaveCSS('outline-style', 'none')
    const pill = page.locator('.view-strip button').last()
    const border = await pill.evaluate(el => getComputedStyle(el).borderColor)
    await pill.focus()
    await expect(pill).toHaveCSS('outline-style', 'none')
    await expect(pill).toHaveCSS('border-color', border)
    await expect(pill).toHaveCSS('box-shadow', 'none')
    await page.locator('.mobile-toggle').tap()
    await openSettings(page)
    await page.getByRole('button', {name: 'General', exact: true}).tap()
    await expect(page.getByText('Compact sidebar')).toHaveCount(0)
    const picker = page.getByLabel('Default home view')
    const shadow = await picker.evaluate(el => getComputedStyle(el).boxShadow)
    await picker.focus()
    await expect(picker).toHaveCSS('outline-style', 'none')
    await expect(picker).toHaveCSS('box-shadow', shadow)
  })

  test('the sidebar opens views and leaves the full height available for content', async ({page}) => {
    await page.goto('./dashboard.html#catalog')
    const menu = page.getByRole('button', {name: 'Open navigation'})
    const nav = page.getByRole('navigation', {name: 'Primary navigation'})
    const source = nav.getByRole('link', {name: 'Material sourcing'})
    const strip = page.getByRole('navigation', {name: 'Material family'})
    await expect(page.locator('.work-body > nav')).toHaveCount(0)
    await page.locator('.buy-card').first().tap()
    await expect(page.getByRole('heading', {name: 'Supplier quotes'})).toBeVisible()
    await expect(page.getByRole('button', {name: 'Request purchase'}).first()).toBeInViewport()
    await menu.tap()
    await expect(source).toHaveAttribute('aria-current', 'page')
    await source.tap()
    const stainless = strip.getByRole('button', {name: 'Stainless steel'})
    await stainless.tap()
    await expect(stainless).toHaveAttribute('aria-pressed', 'true')
    await expect(stainless).toBeInViewport({ratio: 1})
    await menu.tap()
    const orders = nav.getByRole('link', {name: 'Purchase orders'})
    await orders.tap()
    await expect(page.getByRole('heading', {name: 'Purchase orders'})).toBeVisible()
    await menu.press('Enter')
    await expect(orders).toHaveAttribute('aria-current', 'page')
    await source.press('Enter')
    await expect(strip).toBeVisible()
    const scroll = page.locator('html:has(.work-body)')
    await scroll.evaluate(el => el.scrollTop = el.scrollHeight)
    await expect(page.locator('.buy-card').last()).toBeInViewport({ratio: 1})
    await page.setViewportSize({width: 760, height: 390})
    await expect(menu).toBeVisible()
    await fits(page)
    await page.setViewportSize({width: 761, height: 390})
    await expect(menu).toBeHidden()
    await expect(page.locator('.sidebar-resizer')).toBeVisible()
  })
})

async function checkModelInsets(control: Locator) {
  await checkPillPadding(control)
  // A minimum height can add extra space even with correct computed padding.
  const insets = await control.evaluate(button => {
    const box = button.getBoundingClientRect()
    const first = button.firstElementChild!.getBoundingClientRect()
    const last = button.lastElementChild!.getBoundingClientRect()
    return [first.left - box.left, box.right - last.right, first.top - box.top, box.bottom - first.bottom]
  })
  const [left, right, top, bottom] = insets
  expect(Math.abs(top - bottom)).toBeLessThan(.5)
  for (const side of [left, right]) expect(Math.abs(side - 2 * top)).toBeLessThan(.5)
}

// Exercise the same user paths on every engine. The longer geometry audit
// below also checks Chromium's native picker internals and scrollbar widths.
for (const layout of layouts) {
  const mobile = layout.name === 'mobile'
  test.describe('Browser journeys / ' + layout.name, () => {
    test.use({hasTouch:mobile, viewport:{width:layout.width, height:layout.height}})
    test('role prerequisites stay beside their labels without shifting permission rows', async ({page}) => {
      const state = createSeed()
      state.accent = mobile ? '#d8ed9c' : layout.name === 'desktop' ? 'Neutral' : 'Indigo'
      await page.addInitScript(data => {
        sessionStorage.setItem('forgeworks.session.user.v1','admin')
        localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data))
      }, state)
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#catalog')
      const use = (el: Locator) => mobile ? el.tap() : el.click()
      if (mobile) await use(page.locator('.mobile-toggle'))
      await openUsers(page)
      const dialog = page.getByRole('dialog',{name:'Settings'})
      const button = (name:string) => dialog.getByRole('button',{name,exact:true})
      if (mobile) await use(button('Back to Settings'))
      await use(button('Roles'))
      for (const adding of [true, false]) {
        await use(button(adding ? 'Add role' : 'Edit permissions for Operations'))
        const form = dialog.getByRole('form',{name:adding ? 'Add role' : 'Edit role Operations'})
        const finance = form.getByRole('switch',{name:'View finance dashboard'})
        const review = form.getByRole('switch',{name:'Review purchases'})
        const funding = form.getByRole('switch',{name:'Request financing'})
        const viewChart = form.getByRole('switch',{name:'View org chart'})
        const editChart = form.getByRole('switch',{name:'Edit org chart'})
        const prerequisites = form.locator('.setting-toggle-title small')
        await expect(prerequisites).toHaveCount(4)
        await page.evaluate(() => document.fonts.ready)
        for (const colorScheme of ['light','dark'] as const) {
          await page.emulateMedia({colorScheme})
          const amber = colorScheme === 'light' ? 'rgb(128, 64, 0)' : 'rgb(255, 208, 136)'
          for (const hint of await prerequisites.all()) await expect(hint).toHaveCSS('color',amber)
        }
        for (const hint of await prerequisites.all()) {
          expect(await hint.evaluate(el => {
            const label = el.previousElementSibling!.getBoundingClientRect()
            const box = el.getBoundingClientRect()
            return label.right < box.left && box.right <= el.closest('.setting-toggle-row')!.getBoundingClientRect().right &&
              Math.abs(label.top + label.bottom - box.top - box.bottom) < 1
          })).toBe(true)
        }
        const geometry = () => form.evaluate(el => {
          const origin = el.getBoundingClientRect()
          return Array.from(el.querySelectorAll('.setting-toggle-row, strong, small, .setting-switch-target'), node => {
            const box = node.getBoundingClientRect()
            return [box.x - origin.x, box.y - origin.y, box.width, box.height].map(Math.round)
          })
        })
        const before = await geometry()
        for (const enabled of [false,true,false]) {
          if (await finance.isChecked() !== enabled) {
            if (mobile) await finance.tap()
            else await finance.press('Space')
          }
          if (await viewChart.isChecked() !== enabled) await use(viewChart)
          await expect(prerequisites.filter({visible:true})).toHaveCount(enabled ? 1 : 4)
          await expect(editChart).toBeEnabled({enabled})
          await expect(editChart).not.toBeChecked()
          if (enabled) {
            await expect(editChart).not.toHaveAccessibleDescription(/Requires org chart/)
            await use(editChart)
            await expect(editChart).toBeChecked()
          } else await expect(editChart).toHaveAccessibleDescription(/Requires org chart/)
          for (const dependent of [review,funding]) {
            await expect(dependent).toBeEnabled({enabled})
            await expect(dependent).not.toBeChecked()
            if (enabled) {
              await expect(dependent).not.toHaveAccessibleDescription(/Requires finance dashboard/)
              await use(dependent)
              await expect(dependent).toBeChecked()
            } else await expect(dependent).toHaveAccessibleDescription(/Requires finance dashboard/)
          }
          await expect(form.getByRole('switch',{name:'Manage user access'})).toBeDisabled()
          expect(await geometry()).toEqual(before)
        }
        await checkPermissionRows(form)
        if (adding) await use(button('Back to Roles'))
      }
    })

    for (const profile of profiles) test('purchase details keep status below the request ID / ' + profile.name, async ({page}) => {
      await page.addInitScript(({id,compact}) => {
        sessionStorage.setItem('forgeworks.session.user.v1', id)
        localStorage.setItem('codename.navigation.v1.' + id + '.sidebar.compact', compact ? 'compact' : 'full')
      }, {id:profile.id, compact:layout.name === 'compact sidebar'})
      const use = (item: Locator) => mobile ? item.tap() : layout.name === 'compact sidebar' ? item.press('Enter') : item.click()
      const main = page.locator('#main-content')
      const header = main.locator('.buy-page-head')
      const details = main.locator('.buy-detail-body dl')
      const actions = main.locator('.buy-actions button')
      const checkDetails = async (title: string, request: string, status: string, po?: string) => {
        await expect(header.getByRole('heading', {level:1})).toHaveText(title)
        await expect(header).not.toContainText(request)
        if (po) await expect(header).not.toContainText(po)
        await expect(header.locator('.ui-status')).toHaveCount(0)
        await expect(details.locator('dt')).toHaveText([
          ...(po ? ['PO ID','Status','Request ID'] : ['Request ID','Status']), 'Supplier', 'Quantity', 'Unit price', 'Quoted lead time', 'Payment terms', 'Material total',
        ])
        await expect(details.locator('dd').first()).toHaveText(po ?? request)
        if (po) await expect(details.locator('dd').nth(2)).toHaveText(request)
        const badge = details.locator('dd').nth(1).locator('.ui-status')
        await expect(badge).toHaveText(status)
        await expect(badge).toBeVisible()
        const {ink, fill} = await colors(badge)
        expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5)
      }
      for (const colorScheme of ['light','dark'] as const) {
        await page.emulateMedia({colorScheme, reducedMotion:'reduce'})
        await page.goto('./dashboard.html#catalog')
        if (mobile) await use(page.getByRole('button', {name:'Open navigation'}))
        await use(page.getByRole('link', {name:'Purchase orders', exact:true}))
        await expect(header.getByRole('heading')).toHaveText('Purchase orders')
        await expect(main.getByText('Source materials', {exact:true})).toHaveCount(0)
        const request = main.getByRole('link', {name:/REQ-1043/})
        await expect(request).toHaveAttribute('href', '#orders/REQ-1043')
        await use(request)
        await checkDetails('Purchase request', 'REQ-1043', 'Awaiting approval')
        await expect(actions).toHaveText(profile.finance ? ['Decline request', 'Approve request'] : [])
        await use(main.getByRole('button', {name:'Purchase orders', exact:true}))
        await use(main.getByRole('link', {name:/PO-1041/}))
        await checkDetails('Purchase order', 'REQ-1041', 'In transit', 'PO-1041')
        await expect(actions).toHaveText(profile.buying ? ['Confirm receipt'] : [])
        await expect(main.getByText('Tracking ID: DEMO-PO-1041')).toBeVisible()
      }
    })

    test('workspace accents keep primary controls and reactions neutral', async ({page}) => {
      const state = createSeed()
      state.accent = mobile ? '#D8ED9C' : 'Indigo'
      state.notifications = [{id:'review', userId:'ops', senderId:'admin', kind:'chat', read:true,
        createdAt:new Date().toISOString(), message:'Review', reactions:{'👍':['ops'],'👋':['admin']}}]
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), state)
      const main = page.locator('#main-content')
      for (const colorScheme of ['light','dark'] as const) {
        const dark = colorScheme === 'dark'
        await page.emulateMedia({colorScheme,reducedMotion:'reduce'})
        await page.goto('./dashboard.html#orders/REQ-1041')
        const primary = main.getByRole('button',{name:'Confirm receipt'})
        const action = await colors(primary)
        expect(action.fill).toBe(dark ? 'rgb(241, 241, 243)' : 'rgb(36, 36, 38)')
        if (!mobile) {
          await primary.hover()
          await expect(primary).toHaveCSS('background-color',dark ? 'rgb(255, 255, 255)' : 'rgb(16, 16, 18)')
          await page.mouse.move(0,0)
        }
        await page.goto('./dashboard.html#relay/with/admin')
        const mine = main.locator('.reaction-chip[aria-pressed=true]')
        const other = main.locator('.reaction-chip[aria-pressed=false]')
        const selected = await colors(mine)
        expect(selected.ink).toBe(dark ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
        expect(selected.fill).toBe(dark ? 'rgb(65, 65, 69)' : 'rgb(214, 214, 217)')
        expect(selected.fill).not.toBe((await colors(other)).fill)
        const message = main.locator('.thread-entry')
        const body = message.locator('p')
        const checkReactions = async (hovered?:Locator) => {
          const row = await colors(message)
          expect((await colors(mine)).fill).not.toBe((await colors(other)).fill)
          for (const reaction of [mine,other]) {
            const {ink,fill} = await colors(reaction)
            expect(contrast(ink,fill)).toBeGreaterThanOrEqual(4.5)
            expect(fill).not.toBe(row.fill)
            const shadow = await reaction.evaluate(node => getComputedStyle(node).boxShadow)
            if (reaction === hovered) expect(shadow).toContain(selected.ink)
            else if (reaction === mine) expect(shadow).toContain(dark ? 'rgb(153, 153, 161)' : 'rgb(114, 114, 119)')
            else expect(shadow).toBe('none')
          }
        }
        await checkReactions()
        if (!mobile) {
          await body.hover()
          await checkReactions()
          await other.hover()
          await checkReactions(other)
          await body.hover()
        }
        await body.press('Enter')
        await expect(message).toHaveAttribute('data-selected','true')
        await expect(other).toHaveCSS('background-color',dark ? 'rgb(24, 24, 26)' : 'rgb(255, 255, 255)')
        await checkReactions()
        if (!mobile) {
          await other.hover()
          await checkReactions(other)
          await mine.hover()
          await checkReactions(mine)
        }
        await body.press('Enter')
        await expect(message).toHaveAttribute('data-selected','false')
        await main.locator('.relay-composer textarea').fill('Ready')
        await expect(main.locator('.composer-send')).toBeEnabled()
        expect(await colors(main.locator('.composer-send'))).toEqual(action)
      }
    })

    for (const profile of profiles.filter(p => p.finance)) test('Neutral Finance imagery and request IDs / ' + profile.name, async ({page}) => {
      const seed = createSeed()
      seed.accent = mobile ? '#D8ED9C' : layout.name === 'desktop' ? 'Indigo' : 'Neutral'
      await page.addInitScript(({id,seed,compact}) => {
        sessionStorage.setItem('forgeworks.session.user.v1',id)
        localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed))
        localStorage.setItem('codename.navigation.v1.' + id + '.sidebar.compact',compact ? 'compact' : 'full')
      },{id:profile.id,seed,compact:layout.name === 'compact sidebar'})
      const use = (element:Locator) => mobile ? element.tap() : element.click()
      for (const colorScheme of ['light','dark'] as const) {
        await page.emulateMedia({colorScheme,reducedMotion:'reduce'})
        await page.goto('./dashboard.html#finance')
        await expect(page.locator('.mg-review-callout')).toBeVisible()
        const ink = (await colors(page.locator('.mg'))).ink
        await expect(page.locator('.mg-review-callout > svg')).toHaveCSS('color',ink)
        const logos = page.locator('.mg-lenders .mg-icon')
        const initial = await colors(logos.first())
        expect(initial.ink).toBe(ink)
        expect(contrast(initial.ink,initial.fill)).toBeGreaterThanOrEqual(4.5)
        for (const logo of await logos.all()) expect(await colors(logo)).toEqual(initial)
        await use(page.getByRole('button',{name:'Lenders',exact:true}))
        await expect(logos.first()).toBeVisible()
        for (const logo of await logos.all()) expect(await colors(logo)).toEqual(initial)
        await page.goto('./dashboard.html#approvals')
        for (const tab of [/Awaiting review/,/Decision history/]) {
          await use(page.getByRole('button',{name:tab}))
          const ids = page.locator('.mg-approvals .mg-id')
          await expect(ids.first()).toBeVisible()
          for (const id of await ids.all()) {
            await expect(id).toHaveCSS('color',colorScheme === 'dark' ? 'rgb(172, 173, 176)' : 'rgb(82, 82, 87)')
            await id.press('ArrowRight')
            await expect(id).toBeFocused()
            const highlighted = await id.evaluate(node => node.matches(':focus-visible'))
            if (highlighted) await expect(id).toHaveCSS('color',colorScheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
            await id.blur()
            if (!mobile) {
              await id.hover()
              await expect(id).toHaveCSS('color',colorScheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
              await page.mouse.move(0,0)
            }
          }
        }
      }
    })

    for (const profile of profiles) test('Agent skill completion and paperclip focus order / ' + profile.name, async ({page,browserName}) => {
      await useAgent(page)
      await page.addInitScript(({id,compact}) => {
        sessionStorage.setItem('forgeworks.session.user.v1',id)
        localStorage.setItem('codename.navigation.v1.' + id + '.sidebar.compact',compact ? 'compact' : 'full')
      },{id:profile.id,compact:layout.name === 'compact sidebar'})
      for (const colorScheme of ['light','dark'] as const) {
        await page.emulateMedia({colorScheme,reducedMotion:'reduce'})
        await page.goto('./dashboard.html#agent')
        for (const surface of mobile ? ['#main-content'] : ['#main-content','#agent-panel']) {
          if (surface === '#agent-panel') await page.locator('.agent-button').click()
          const card = page.locator(surface + ' .composer-card')
          const draft = card.getByLabel('Message Agent')
          const attach = card.getByRole('button',{name:'Attach files'})
          const model = card.getByRole('button',{name:/^Agent model,/})
          const send = card.getByRole('button',{name:'Send message'})
          const next = mobile ? tabToNextControl(browserName) : 'Tab'
          await expect(attach.locator('svg.lucide-paperclip')).toBeVisible()
          await expect(send).toBeDisabled()
          await expect(card).toHaveJSProperty('tabIndex',-1)
          await attach.press('Shift+' + next)
          await expect(draft).toBeFocused()
          await expect(card).toHaveCSS('outline-style','none')
          await draft.fill('/feed')
          await expect(page.getByRole('option',{name:/Feedback/})).toBeVisible()
          await draft.press('Tab')
          await expect(draft.locator('.chat-skill')).toHaveText('Feedback')
          await expect(draft).toBeFocused()
          await expect(card).toHaveCSS('outline-style','none')
          await expect(send).toHaveJSProperty('disabled',true)
          await page.keyboard.type('next')
          await expect(draft).toHaveText('Feedback next')
          const blue = colorScheme === 'light' ? 'rgb(20, 92, 204)' : 'rgb(145, 190, 255)'
          for (const button of [attach,model]) {
            await page.keyboard.press(next)
            await expect(button).toBeFocused()
            await expect(button).toBeInViewport()
            await expect(button).toHaveCSS('outline-color',blue)
            await expect(button).toHaveCSS('outline-width','2px')
            await expect(card).toHaveCSS('outline-style','none')
          }
          await page.keyboard.press(next)
          await expect(card).not.toBeFocused()
          await expect(send).not.toBeFocused()
          // Mobile Firefox can retain the last button's focus at the page boundary.
          if (!mobile) await expect(card.locator(':focus')).toHaveCount(0)
          await model.focus()
          for (const control of [attach,draft]) {
            await page.keyboard.press('Shift+' + next)
            await expect(control).toBeFocused()
          }
          await expect(card).toHaveCSS('outline-style','none')
          await page.keyboard.type('!')
          await expect(draft).toHaveText('Feedback next!')
          if (surface === '#agent-panel') await page.getByRole('button',{name:'Close Agent'}).click()
        }
      }
    })

    test('Tab restores the draft caret and selection in Agent and Relay composers', async ({page,browserName}) => {
      await useAgent(page)
      await page.emulateMedia({reducedMotion:'reduce',colorScheme:mobile ? 'dark' : 'light'})
      await page.addInitScript(compact => {
        localStorage.setItem('codename.navigation.v1.ops.sidebar.compact',compact ? 'compact' : 'full')
      },layout.name === 'compact sidebar')

      async function roundTrip(body:Locator) {
        const next = tabToNextControl(browserName)
        await body.press(next)
        await expect(page.locator(':focus')).toHaveAccessibleName('Attach files')
        await page.keyboard.press('Shift+' + next)
        await expect(body).toBeFocused()
        await expect(body).toHaveCSS('outline-style','none')
        const card = page.locator('.composer-card:focus-within')
        await expect(card).toHaveCSS('outline-style','none')
        await expect(card).toHaveJSProperty('tabIndex',-1)
      }
      async function edit(body:Locator) {
        await body.fill('first')
        await body.press('Shift+Enter')
        await page.keyboard.type('last')
        await roundTrip(body)
        await page.keyboard.type('!')
        const textarea = await body.evaluate(el => el instanceof HTMLTextAreaElement)
        const check = (expected:string) => textarea ? expect(body).toHaveValue(expected) : expect(body).toHaveText(expected,{useInnerText:true})
        await check('first\nlast!')
        for (let i = 0; i < 'st!'.length; i++) await body.press('ArrowLeft')
        await roundTrip(body)
        await page.keyboard.type('X')
        await check('first\nlaXst!')
        await body.press('Shift+ArrowLeft')
        await roundTrip(body)
        await page.keyboard.type('Y')
        await check('first\nlaYst!')

        // A pointer return should place a fresh caret, even with a saved selection.
        await body.fill('different')
        await body.press(tabToNextControl(browserName))
        const position = {x:2, y:10}
        if (mobile) await body.tap({position})
        else await body.click({position})
        await page.keyboard.type('Z')
        await check('Zdifferent')
      }

      await page.goto('./dashboard.html#agent')
      for (const surface of mobile ? ['#main-content'] : ['#main-content','#agent-panel']) {
        if (surface === '#agent-panel') await page.locator('.agent-button').click()
        const body = page.locator(surface).getByLabel('Message Agent')
        await edit(body)
        await body.fill('/feed')
        await expect(page.getByRole('option',{name:/Feedback/})).toBeVisible()
        await body.press('Tab')
        await expect(body.locator('.chat-skill')).toHaveText('Feedback')
        await roundTrip(body)
        await page.keyboard.type('next')
        await expect(body).toHaveText('Feedback next')
        await expect(body.locator('.chat-skill')).toHaveText('Feedback')
        if (surface === '#agent-panel') await page.getByRole('button',{name:'Close Agent'}).click()
      }
      await page.goto('./dashboard.html#relay/with/admin')
      await edit(page.getByRole('textbox',{name:'Message Kevin McCarthy'}))
    })

    test('Tab highlights visible controls in blue independently of workspace accents', async ({page,browserName}) => {
      const state = agentSeed()
      state.notifications.push({id:'unread',userId:'ops',kind:'chat',senderId:'admin',message:'New delivery',
        read:false,createdAt:new Date().toISOString()})
      state.accent = mobile ? '#ff00cc' : layout.name === 'desktop' ? 'Amber' : 'Indigo'
      await page.addInitScript(({state,compact}) => {
        localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(state))
        localStorage.setItem('codename.navigation.v1.ops.sidebar.compact',compact ? 'compact' : 'full')
      },{state,compact:layout.name === 'compact sidebar'})
      for (const colorScheme of ['light','dark'] as const) {
        await page.emulateMedia({colorScheme,reducedMotion:'reduce'})
        await page.goto('./dashboard.html#relay')
        const blue = colorScheme === 'light' ? 'rgb(20, 92, 204)' : 'rgb(145, 190, 255)'
        const ring = async (item:Locator) => {
          await expect(item).toBeInViewport()
          await expect(item).toHaveCSS('outline-color',blue)
          await expect(item).toHaveCSS('outline-width','2px')
        }
        if (mobile) {
          const toggle = page.locator('.mobile-toggle')
          await expect(page.locator('#workspace-sidebar')).toHaveAttribute('inert','')
          await toggle.tap()
          await expect(page.locator('.menu-close')).toBeFocused()
          await page.keyboard.press(tabToNextControl(browserName))
          await ring(page.locator('#workspace-sidebar :focus'))
          await page.keyboard.press('Escape')
          await expect(toggle).toBeFocused()
        } else {
          await expect(page.locator(layout.name === 'desktop' ? '.rail-modules' : '#module-panel')).toHaveAttribute('inert','')
          await expect(page.locator('#notification-panel')).toHaveAttribute('inert','')
          await expect(page.locator('#agent-panel')).toHaveAttribute('inert','')
        }
        const read = page.locator('.topbar').getByRole('button',{name:'Mark all as read'})
        const compose = page.getByRole('button',{name:'New',exact:true})
        const next = tabToNextControl(browserName)
        await read.press(next)
        await expect(compose).toBeFocused()
        await ring(compose)
        await compose.press('Shift+' + next)
        await expect(read).toBeFocused()
        await ring(read)
        await compose.press('Enter')
        if (mobile) await expect(page.locator('.messenger > aside')).toHaveAttribute('inert','')
        const back = page.getByRole('button',{name:'Back to Relay'})
        await back.press('Tab')
        await expect(page.getByRole('combobox',{name:'To',exact:true})).toBeFocused()
        await ring(page.locator('.recipient-row'))
      }
    })

    for (const profile of profiles) test('Relay New and pane layout / ' + profile.name, async ({page}) => {
      const compact = layout.name === 'compact sidebar'
      const state = agentSeed()
      state.accent = compact ? 'Indigo' : mobile ? '#d8ed9c' : 'Neutral'
      await page.addInitScript(({id,compact,state}) => {
        sessionStorage.setItem('forgeworks.session.user.v1',id)
        localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(state))
        localStorage.setItem('codename.navigation.v1.' + id + '.sidebar.compact',compact ? 'compact' : 'full')
      },{id:profile.id,compact,state})
      const use = (item:Locator) => mobile ? item.tap() : item.click()
      const button = (name:string) => page.getByRole('button',{name,exact:true})
      const list = page.getByRole('complementary',{name:'Conversations'})
      const to = page.getByRole('combobox',{name:'To',exact:true})
      for (const colorScheme of ['light','dark'] as const) {
        await page.emulateMedia({colorScheme,reducedMotion:'reduce'})
        await page.goto('./dashboard.html#relay')
        const toolbar = page.locator('.topbar').getByRole('group',{name:'Relay actions'})
        if (mobile) {
          await use(page.locator('.mobile-toggle'))
          await expect(page.locator('.topbar[inert] .mobile-relay-bar')).toBeAttached()
          const backgroundNew = toolbar.getByRole('button',{name:'New',exact:true})
          await backgroundNew.evaluate(button => (button as HTMLButtonElement).focus())
          await expect(page.getByRole('button',{name:'Close navigation'})).toBeFocused()
          await use(page.getByRole('link',{name:'Relay',exact:true}))
        }
        const heading = page.locator(mobile ? '.topbar h1' : '.topbar .breadcrumb')
        await expect(heading).toHaveText('Relay')
        const read = toolbar.getByRole('button',{name:'Mark all as read'})
        const compose = toolbar.getByRole('button',{name:'New',exact:true})
        await expect(read).toBeDisabled()
        await expect(compose).toBeEnabled()
        await expect(page.locator('.topbar, .messenger').locator('input, [role=search]')).toHaveCount(0)
        const [titleBox,readBox,newBox] = await Promise.all([heading,read,compose].map(async item => (await item.boundingBox())!))
        expect(readBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width)
        expect(newBox.x).toBeGreaterThanOrEqual(readBox.x + readBox.width)
        for (const box of [readBox,newBox]) expect(box.y + box.height/2).toBeCloseTo(titleBox.y + titleBox.height/2,0)
        await checkTooltip(compose,'New','left',colorScheme)
        await use(button('New'))
        const title = page.locator('.new-message h2')
        await expect(title).toHaveText('New chat')
        await expect(page.locator('.recipient-row')).toHaveText('')
        await expect(to).toHaveAttribute('placeholder','Find a workspace member')
        await use(to)
        const people = page.getByRole('listbox',{name:'Recipient suggestions'})
        await expect(people.getByRole('option')).toHaveCount(profiles.length - 1)
        await expect(people.getByRole('option',{name:profile.name})).toHaveCount(0)
        await to.fill('No such member')
        await expect(page.getByText('No matching people')).toBeVisible()
        await to.press('Enter')
        await expect(title).toBeVisible()
        const person = profiles.find(other => other.id !== profile.id)!
        const part = person.name.slice(1,4)
        await to.fill(part)
        const match = people.getByRole('option').locator('.recipient-details > span')
        await expect(match).toHaveText(person.name)
        expect((await searchHits(match)).map(hit => hit.text)).toEqual([part])
        expect(await match.evaluate(label => label.getBoundingClientRect().height)).toBeCloseTo(
          await match.evaluate(label => parseFloat(getComputedStyle(label).lineHeight)),0)
        await to.press('ArrowDown')
        await to.press('Enter')
        const chip = button('Remove ' + person.name)
        await checkPillPadding(chip)
        // The minimum touch height can add extra space even when the computed
        // CSS padding has the right ratio. Check the visible insets as well.
        const insets = await chip.evaluate(node => {
          const box = node.getBoundingClientRect()
          const text = node.querySelector('span')!.getBoundingClientRect()
          const icon = node.querySelector('svg')!.getBoundingClientRect()
          const frame = node.clientLeft
          return {top:text.top - box.top - frame, bottom:box.bottom - text.bottom - frame,
            left:text.left - box.left - frame, right:box.right - icon.right - frame}
        })
        expect(insets.top).toBeCloseTo(insets.bottom,0)
        expect(insets.left).toBeCloseTo(2 * insets.top,0)
        expect(insets.right).toBeCloseTo(insets.left,0)
        await expect(to).not.toHaveAttribute('placeholder')
        await expect(to).toHaveValue('')
        const chipBox = (await chip.boundingBox())!
        const inputBox = (await to.boundingBox())!
        expect(inputBox.x - chipBox.x - chipBox.width).toBeCloseTo(4,0)
        expect(inputBox.y + inputBox.height/2).toBeCloseTo(chipBox.y + chipBox.height/2,0)
        if (!mobile) {
          await chip.locator('span').hover()
          await expect(chip.locator('svg')).toHaveCSS('color',colorScheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
        }
        await expect(button('Open chat')).toBeEnabled()
        await to.press('Enter')
        const draft = page.getByRole('textbox',{name:'Message ' + person.name})
        await draft.fill('Keep this draft')
        const active = colorScheme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'
        const tools = page.locator('.thread-tools').getByRole('button')
        await expect(tools).toHaveCount(1)
        await expect(tools).toHaveAccessibleName('Search thread')
        if (mobile) await expect(toolbar).toHaveCount(0)
        else await expect(toolbar).toBeVisible()
        await checkTooltip(button('Attach files'),'Attach files','auto',colorScheme)
        await checkTooltip(button('Search thread'),'Search thread','left',colorScheme)
        await use(button('Search thread'))
        const find = page.getByRole('searchbox',{name:'Search thread'})
        await expect(find).toBeFocused()
        const searchBox = page.locator('.thread-search .ui-search')
        const border = await searchBox.evaluate(el => getComputedStyle(el).borderColor)
        const magnifier = searchBox.locator('> svg')
        await expect(magnifier).toBeVisible()
        await expect(magnifier).toHaveCSS('color',active)
        await find.fill('Keep this draft')
        await expectCaretColor(find,active)
        await expect(page.locator('.thread-search output')).toHaveText('No matches')
        await expect(button('Next match')).toBeDisabled()
        await draft.focus()
        await expect(find).toBeHidden()
        await expect(draft).toBeFocused()
        await use(button('Search thread'))
        await expect(find).toHaveValue('Keep this draft')
        await expect(searchBox).toHaveCSS('border-color',border)
        await use(button('Close search'))
        await expect(draft).toHaveValue('Keep this draft')
        if (!mobile) {
          const bell = page.locator('.bell-button')
          const agent = page.locator('.agent-button')
          await expect(list).toBeVisible()
          for (const toggle of [bell,agent,bell]) {
            await use(toggle)
            await expect(list).toBeHidden()
            await expect(compose).toBeInViewport({ratio:1})
            await expect(draft).toHaveValue('Keep this draft')
          }
          await use(agent)
          await expect(list).toBeVisible()
          await use(agent)
          await expect(list).toBeHidden()
          await expect(page.locator('#agent-panel .chat-editor')).toHaveAttribute('aria-placeholder','Ask anything. / skills')
          await use(agent)
          await expect(list).toBeVisible()
        } else await expect(list).toBeHidden()
        await use(button('Back to Relay'))
        await expect(list).toBeVisible()
        await expect(list.locator('[aria-current=true]')).toHaveCount(0)
        if (!mobile) {
          const bell = page.locator('.bell-button')
          await use(bell)
          const contact = list.locator('.message-contact').filter({hasText:person.name})
          if (compact) await contact.press('Enter')
          else await use(contact)
          await expect(draft).toBeVisible()
          await expect(list).toBeHidden()
          await expect(bell).toHaveAttribute('aria-expanded','true')
          await expect(page.locator('#notification-panel')).toBeInViewport()
          await use(button('Back to Relay'))
          await expect(list).toBeVisible()
          await expect(bell).toHaveAttribute('aria-expanded','true')
          await expect(list.locator('[aria-current=true]')).toHaveCount(0)
          await use(bell)
        }
      }
    })

    test('model selector keeps 2:1 rendered insets at both densities', async ({page}) => {
      await useAgent(page)
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#agent')
      if (!mobile) await page.locator('.agent-button').click()
      const control = page.locator((mobile ? '#main-content' : '#agent-panel') + ' .composer-model')
      await expect(control).toBeVisible()
      for (const density of ['standard','compact']) {
        await page.evaluate(d => document.documentElement.dataset.density = d, density)
        await checkModelInsets(control)
        await control.press('ArrowDown')
        await expect(page.getByRole('dialog',{name:'Model and effort'})).toBeVisible()
        await checkModelInsets(control)
        await page.keyboard.press('Escape')
        await expect(control).toBeFocused()
      }
    })

    for (const profile of profiles) test('pill padding and material text highlights / ' + profile.name, async ({page}) => {
      await page.addInitScript(id => sessionStorage.setItem('forgeworks.session.user.v1', id), profile.id)
      const strip = page.locator('.view-strip')
      for (const route of ['catalog','finance','approvals']) {
        await page.goto('./dashboard.html#' + route)
        if (route !== 'catalog' && !profile.finance) {
          await expect(page.getByRole('heading',{name:'Access restricted'})).toBeVisible()
          await expect(strip).toHaveCount(0)
          continue
        }
        const second = strip.getByRole('button').nth(1)
        await expect(second).toBeVisible()
        for (const density of ['standard','compact']) {
          await page.evaluate(value => document.documentElement.dataset.density = value, density)
          await checkPillPadding(strip.locator('button, .ui-count'))
          if (route === 'catalog') {
            const card = page.locator('.buy-card').first()
            const compare = card.locator('.buy-compare')
            const typography = await card.locator('.buy-card-price').evaluate(el => {
              const style = getComputedStyle(el)
              return {size:style.fontSize, weight:style.getPropertyValue('--weight-semibold').trim()}
            })
            await expect(compare).toHaveCSS('font-size', typography.size)
            await expect(compare).toHaveCSS('font-weight', typography.weight)
          }
        }
        if (route === 'catalog') {
          const card = page.locator('.buy-card').first()
          const compare = card.locator('.buy-compare')
          await page.evaluate(() => document.fonts.ready)
          for (const colorScheme of ['light','dark'] as const) {
            await page.emulateMedia({colorScheme})
            // Start on a real control outside the card in each theme.
            if (!mobile) await second.hover()
            await second.focus()
            const rest = await colors(card)
            const border = await card.evaluate(el => getComputedStyle(el).borderTopColor)
            const gray = colorScheme === 'light' ? 'rgb(82, 82, 87)' : 'rgb(172, 173, 176)'
            const emphasis = colorScheme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'
            await expect(compare).toHaveCSS('color', gray)
            if (!mobile) {
              await card.hover({position:{x:20,y:20}})
              await expect(compare).toHaveCSS('color', emphasis)
              await second.hover()
              await expect(compare).toHaveCSS('color', gray)
            }
            await compare.focus()
            await expect(compare).toHaveCSS('color', emphasis)
            await expect(compare).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
            await expect(card).toHaveCSS('border-top-color',border)
            expect(await colors(card)).toEqual(rest)
          }
        }
        if (mobile) await second.tap()
        else await second.press('Space')
        await expect(second).toHaveAttribute('aria-pressed','true')
        await checkPillPadding(strip.locator('button, .ui-count'))
      }
    })

    for (const profile of profiles) for (const theme of ['light','dark'] as const) {
      test(profile.name + ' / ' + theme, async ({page}) => {
        const errors: string[] = []
        page.on('pageerror', error => errors.push(error.message))
        await page.emulateMedia({colorScheme:theme, reducedMotion:'reduce'})
        const state = agentSeed()
        const compact = layout.name === 'compact sidebar'
        state.accent = compact ? 'Indigo' : mobile ? '#d8ed9c' : 'Neutral'
        const [a,b] = state.users.filter(person => person.id !== profile.id)
        b.email = 'planner@example.com'
        for (const [i,user] of [a,b].entries()) state.notifications.push({
          id:'sender-' + i, userId:profile.id, kind:'skills', senderId:user.id,
          createdAt:new Date(Date.now() - 60000 * i).toISOString(), message:'From ' + user.name, read:false,
        })
        await page.addInitScript(({id,state,compact}) => {
          sessionStorage.setItem('forgeworks.session.user.v1',id)
          localStorage.setItem('codename.navigation.v1.' + id + '.sidebar.compact',compact ? 'compact' : 'full')
          localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(state))
        },{id:profile.id,state,compact})
        const use = (item:Locator) => mobile ? item.tap() : item.click()
        const menu = page.getByRole('button',{name:'Open navigation'})
        await page.goto('./dashboard.html#agent')
        const editor = page.locator('#main-content .chat-editor')
        await expect(editor).toHaveAttribute('aria-placeholder','Ask anything. / skills')
        await checkPillPadding(page.locator('.chat-title, .composer-model'))
        const tab = page.locator('.chat-new')
        const idle = await colors(tab)
        const trigger = tab.locator('.chat-history-trigger')
        if (compact) await trigger.press('ArrowDown')
        else await use(tab.locator('.chat-title'))
        await expect(trigger).toHaveAttribute('aria-expanded','true')
        if (!mobile) await page.mouse.move(0,0)
        expect((await colors(tab)).fill).not.toBe(idle.fill)
        await editor.focus()
        await expect(trigger).toHaveAttribute('aria-expanded','false')
        await expect(tab).toHaveCSS('background-color',idle.fill)
        await editor.fill('Draft /fee')
        await use(page.getByRole('option',{name:/Feedback/}))
        if (mobile) {
          await expect(menu.locator('svg rect[rx]')).toHaveCount(4)
          await use(menu)
        }
        await openSettings(page)
        const settings = page.getByRole('dialog',{name:'Settings'})
        await expect(settings.getByRole('button',{name:'Roles',exact:true})).toHaveCount(profile.admin ? 1 : 0)
        await use(settings.getByRole('button',{name:'Security & access',exact:true}))
        const sessions = settings.locator('.session-details')
        await expect(sessions).toHaveCount(3)
        for (const session of await sessions.all()) {
          await expect(session).toHaveCSS('column-gap',layout.width < 360 ? '12px' : layout.width <= 760 ? '20px' : '24px')
          expect(await session.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        }
        await use(settings.getByRole('button',{name:'Close settings'}))
        await expect(settings).toHaveCount(0)
        if (mobile) await use(page.locator('.menu-close'))
        await expect(editor).toHaveText('Draft Feedback')
        expect(await editor.evaluate(el => getComputedStyle(el,'::before').content)).toBe('none')
        if (mobile) await use(menu)
        const initials = await colors(page.locator('.rail-profile'))
        expect(initials.ink).toBe(theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(227, 228, 230)')
        expect(contrast(initials.ink,initials.fill)).toBeGreaterThanOrEqual(4.5)
        const link = page.getByRole('link',{name:'Relay',exact:true})
        const unread = link.locator('.message-count')
        await expect(unread).toHaveText('2')
        const badge = {fill:'rgb(211, 42, 70)', ink:'rgb(255, 255, 255)'}
        if (compact) expect(await colors(unread)).toEqual(badge)
        await use(link)
        if (compact) expect(await colors(unread)).toEqual(badge)
        await expect(page.getByRole('group',{name:'Message controls'})).toHaveCount(0)
        await use(page.locator('.topbar').getByRole('button',{name:'New',exact:true}))
        const to = page.getByRole('combobox',{name:'To',exact:true})
        await to.fill('PLANNER@EX')
        await expectCaretColor(to,theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
        const people = page.getByRole('listbox',{name:'Recipient suggestions'})
        await expect(people).toBeInViewport({ratio:1})
        await expect(people.getByRole('option')).toHaveCount(1)
        await expect(people.getByRole('option')).toContainText(b.name)
        expect((await searchHits(people)).map(hit => hit.text)).toEqual(['planner@ex'])
        await to.press('Escape')
        await expect(people).toBeHidden()
        await use(page.getByRole('button',{name:'Back to Relay'}))
        await expect(page.locator('.messages article')).toHaveCount(2)
        for (const person of [a,b]) {
          const contact = page.locator('.message-contact').filter({hasText:person.name})
          if (!mobile) {
            await contact.hover()
            await expect(contact).toHaveCSS('background-color',sidebarHover[theme].fill)
          }
          await use(contact)
          await expect(page.locator('.thread-log')).toContainText('From ' + person.name)
          if (!mobile) await expect(contact).toHaveCSS('background-color',theme === 'light' ? 'rgb(222, 223, 226)' : 'rgb(39, 39, 42)')
          await use(page.getByRole('button',{name:'Back to Relay'}))
        }
        await expect(page.locator('.message-count')).toHaveCount(0)
        expect(errors).toEqual([])
      })
    }
  })
}

for (const profile of profiles) {
  for (const theme of ['light', 'dark'] as const) {
    for (const layout of layouts) {
      const scenario = `${profile.name} / ${theme} / ${layout.name}`
      const isMobile = layout.name === 'mobile'
      const agentInk = theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'
      const dotFill = /^url\(/

      async function prepareLayout(page: Page) {
        await seedNotices(page)
        const errors: string[] = []
        page.on('pageerror', error => errors.push(error.message))
        await page.setViewportSize({width: layout.width, height: layout.height})
        await page.emulateMedia({colorScheme: theme})
        return errors
      }

      test('Navigation and settings / ' + scenario, {tag:'@chromium-layout'}, async ({page}) => {
        const errors = await prepareLayout(page)
        await page.goto('./dashboard.html')
        const logo = page.locator('.company-logo:visible')
        const workspaceName = page.locator('.workspace-name')
        const topButtons = page.locator('.topbar').getByRole('button')
        await expect(topButtons).toHaveCount(layout.name === 'mobile' ? 2 : 1)
        await expect(topButtons.last()).toHaveAccessibleName(/^Notifications,/)
        let initialScroll = 0
        if (layout.name === 'mobile') {
          initialScroll = await page.evaluate(() => {
            window.scrollTo(0, document.documentElement.scrollHeight)
            return window.scrollY
          })
          expect(initialScroll).toBeGreaterThan(0)
          await expect(logo).toHaveCount(0)
          const hamburger = (await page.locator('.menu-icon').boundingBox())!
          expect(hamburger).toMatchObject({width: 44, height: 44})
          await expect(page.locator('.menu-icon')).toHaveCSS('border-radius', '50%')
          await expect(workspaceName).toBeVisible()
          const title = (await workspaceName.boundingBox())!
          expect(hamburger.x + hamburger.width / 2).toBeLessThan(title.x)
          await checkTooltip(page.locator('.mobile-toggle'), 'Open navigation', 'auto', theme)
          await page.getByRole('button', {name: 'Open navigation'}).click()
        }
        await expect(logo).toHaveCount(1)
        await expect(logo).toBeInViewport()
        await expect(logo).toHaveCSS('width', '24px')
        await expect(logo).toHaveCSS('height', '24px')
        if (isMobile) await expect(page.locator('.topbar')).toHaveAttribute('inert', '')
        else await expect(workspaceName).toBeHidden()
        if (isMobile) await expect(page.locator('.sidebar')).toBeInViewport({ratio: 1})
        const logoBox = (await logo.boundingBox())!
        expect(logoBox.x).toBeCloseTo(logoBox.y)
        const logoCenter = logoBox.y + logoBox.height / 2
        await switchUser(page, profile.name)
        await expect(page.locator('.settings-dialog')).toBeHidden()
        await expect(topButtons).toHaveCount(layout.name === 'mobile' ? 2 : 1)
        const areas = page.getByRole('navigation', {name: 'Workspace areas'})
        if (layout.name === 'mobile') await page.getByRole('button', {name: 'Open navigation'}).click()
        const moduleNames = profile.admin ? ['Finance', 'People', 'Procurement'] : profile.finance ? ['Finance', 'Procurement'] : ['Procurement']
        const headings = page.getByRole('navigation', {name: 'Primary navigation'}).getByRole('heading')
        const areaLinks = areas.locator('.rail-modules').getByRole('link')
        const tabNames = await page.locator('.nav-panel .nav-link').allTextContents()
        await expect(headings).toHaveText(moduleNames)
        expect(tabNames.slice(0, 2)).toEqual(['Agent', 'Relay'])
        const agentLink = page.locator('.nav-panel [data-nav-path="agent"]')
        await expect(agentLink).toHaveAccessibleName('Agent')
        await expect(agentLink.locator('.agent-blob')).toBeVisible()
        const agentText = agentLink.locator('.agent-label > svg[aria-hidden="true"]')
        await expect(agentLink.locator('.agent-blob path')).toHaveCSS('fill', dotFill)
        await expect(agentText).toBeVisible()
        await expect(agentText).toHaveCSS('stroke', agentInk)
        const textHeight = await page.locator('.nav-panel [data-nav-path="catalog"] .icon-label').evaluate(el => el.getBoundingClientRect().height)
        expect((await agentText.boundingBox())!.height).toBeCloseTo(textHeight, 0)
        const agent = page.locator('.agent-button')
        if (layout.name === 'mobile') await expect(agent).toHaveCount(0)
        else {
          await expect(agent).toHaveAttribute('aria-expanded', 'false')
          await expect(agent).toHaveAccessibleName('Agent')
          await expect(agent.locator('.agent-blob')).toBeVisible()
          await expect(agent.locator('.agent-blob path')).toHaveCSS('fill', dotFill)
          await expect(agent.locator('.agent-label > svg')).toHaveCSS('stroke', agentInk)
          await expect(agent.locator('.agent-label > svg[aria-hidden="true"]')).toBeVisible()
          await expect(agent).toHaveCSS('font-size', await workspaceName.evaluate(el => getComputedStyle(el).fontSize))
          const account = (await page.locator('.rail-profile').boundingBox())!
          const button = (await agent.boundingBox())!
          expect(button.y).toBeCloseTo(account.y)
          expect(button.height).toBe(account.height)
          expect(layout.width - button.x - button.width).toBeCloseTo(account.x)
          await agent.hover()
          await expect(agent).toHaveCSS('color', theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
          await expect(agent).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
          await agent.click()
          await expect(page.locator('.agent-panel h2')).toHaveText('New chat')
          await expect(page.locator('.agent-panel h2 svg')).toHaveCount(0)
          await expect(page.locator('.agent-panel')).toBeVisible()
          const chatTitle = (await page.locator('.agent-panel h2').boundingBox())!
          expect(chatTitle.x).toBeCloseTo((await page.locator('.agent-panel').getByRole('form', {name:'Chat input'}).boundingBox())!.x)
          const bottomInset = () => page.locator('.agent-panel').evaluate(pane => {
            const frame = pane.getBoundingClientRect()
            const composer = pane.querySelector('.agent-composer')!.getBoundingClientRect()
            return Math.abs((frame.bottom - composer.bottom) - (composer.left - frame.left))
          })
          await expect.poll(bottomInset).toBeLessThan(1)
          await page.locator('.bell-button').click()
          const filter = page.getByLabel('Filter notifications')
          await filter.hover()
          await expect(agent).toHaveAttribute('aria-expanded', 'true')
          await expect(filter).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
          await expect.poll(bottomInset).toBeLessThan(1)
          await page.getByRole('button', {name:'Close Agent', exact:true}).click()
          await page.locator('.bell-button').click()
          await expect(page.locator('.side-pane:visible')).toHaveCount(0)
        }
        if (layout.name === 'mobile') {
          const drawer = page.locator('.sidebar')
          await expect.poll(() => drawer.boundingBox()).toEqual({x: 0, y: 0, width: Math.min(320, layout.width - 48), height: layout.height})
          const links = page.getByRole('navigation', {name: 'Primary navigation'}).getByRole('link')
          const destinations = ['#agent', '#relay', '#catalog', '#suppliers', '#orders']
          if (profile.finance) destinations.push('#approvals', '#finance')
          if (profile.admin) destinations.push('#org-chart','#onboarding','#hiring','#time-tracking','#employees')
          expect(await links.evaluateAll(items => items.map(a => a.getAttribute('href')).sort())).toEqual(destinations.sort())
          const rows = await links.evaluateAll(items => items.map(link => {
            const row = link.getBoundingClientRect()
            const previous = link.previousElementSibling ?? link.closest('.nav-group')!.querySelector('h2')
            return {height: row.height, gap: previous ? row.top - previous.getBoundingClientRect().bottom : 0, expected: link.previousElementSibling ? 4 : 0}
          }))
          for (const row of rows) {
            expect(row.height).toBe(44)
            expect(row.gap).toBeCloseTo(row.expected)
          }
        }
        await expect(areaLinks).toHaveCount(0)
        await expect(areas.getByRole('link')).toHaveCount(1)
        await expect(areas.getByRole('link')).toHaveAccessibleName('Demo guide')
        await expect(page.locator('.sidebar a[href="#inbox"]')).toHaveCount(0)
        const gutters = await page.locator('.nav-panel').evaluate(panel => {
          const box = panel.getBoundingClientRect()
          const tab = panel.querySelector('.nav-link')!.getBoundingClientRect()
          const end = window.matchMedia('(max-width:760px)').matches
            ? box.right : document.querySelector('.work-body')!.getBoundingClientRect().left
          return [tab.left - box.left - panel.clientLeft, end - tab.right]
        })
        expect(gutters[0]).toBeCloseTo(gutters[1])
        if (layout.name === 'mobile') expect(gutters).toEqual([16, 16])
        if (layout.name !== 'mobile') {
          const railBounds = await areas.boundingBox()
          const icon = areas.locator('.guide-link svg')
          const iconBounds = await icon.boundingBox()
          const toggle = page.getByRole('separator', {name: 'Resize sidebar'})
          expect(railBounds!.width).toBe(64)
          expect(iconBounds!.width).toBe(18)
          await toggle.press('Enter')
          await expect(toggle).toHaveAttribute('aria-valuenow', '0')
          await expect(page.locator('.nav-panel')).toBeHidden()
          expect(await areas.boundingBox()).toEqual(railBounds)
          await expect(areas).toBeVisible()
          await expect(workspaceName).toBeVisible()
          const compactName = (await workspaceName.boundingBox())!
          expect(compactName.x).toBeCloseTo((await page.locator('.breadcrumb').boundingBox())!.x)
          expect(compactName.y + compactName.height / 2).toBeCloseTo(logoCenter, 1)
          await expect(areaLinks).toHaveCount(tabNames.length)
          for (const [index, name] of tabNames.entries()) {
            await expect(areaLinks.nth(index)).toHaveAccessibleName(name)
            await checkTooltip(areaLinks.nth(index), name, 'right', theme)
          }
          await page.mouse.move(0, 0)
          await expect(page.getByRole('tooltip')).toHaveCount(0)
          await areaLinks.first().focus()
          await page.keyboard.press('Tab')
          await expect(page.getByRole('tooltip')).toHaveText(tabNames[1])
          await page.keyboard.press('Escape')
          await expect(page.getByRole('tooltip')).toHaveCount(0)
          await expect(areaLinks.nth(1)).toBeFocused()
          // Move keyboard focus off the link before checking resting pointer colors.
          await toggle.focus()
          const firstButton = (await areaLinks.first().boundingBox())!
          const topControl = (await page.locator('.topbar-controls').boundingBox())!
          expect(firstButton.y).toBeCloseTo(topControl.y)
          expect(firstButton.height).toBeCloseTo(topControl.height)
          const buttons = await areaLinks.evaluateAll(links => links.map(link => {
            const group = link.closest('.rail-group')!
            return {...link.getBoundingClientRect().toJSON(), groupTop: group.getBoundingClientRect().top,
              divider: parseFloat(getComputedStyle(group, '::before').height) || 0}
          }))
          expect(buttons[1].groupTop).toBeCloseTo(buttons[0].groupTop)
          expect(buttons[2].groupTop).toBeCloseTo(topControl.y + buttons[0].height + buttons[1].height + 16)
          for (const [index, button] of buttons.entries()) {
            expect(button.x + button.width / 2).toBeCloseTo(logoBox.x + logoBox.width / 2)
            if (!index) continue
            const prev = buttons[index - 1]
            if (button.groupTop !== prev.groupTop) {
              expect(button.divider).toBe(1)
              expect(button.groupTop - prev.bottom).toBeCloseTo(8)
              expect(button.y - button.groupTop - button.divider).toBeCloseTo(8)
            } else expect(button.y - prev.bottom).toBeCloseTo(8)
          }
          const collapsedRail = (await areas.boundingBox())!
          expect(await page.locator('.sidebar').boundingBox()).toEqual(collapsedRail)
          const panelLeft = (await page.locator('.work-body').boundingBox())!.x
          expect(collapsedRail.x + collapsedRail.width).toBeCloseTo(panelLeft)
          for (const item of await areas.locator('.company-logo, a, svg, button, .avatar').all()) {
            const bounds = (await item.boundingBox())!
            const rightGap = panelLeft - (bounds.x + bounds.width)
            expect(rightGap).toBeCloseTo(bounds.x)
          }
          expect(await icon.boundingBox()).toEqual(iconBounds)
          if (layout.name === 'desktop') {
            await toggle.press('Enter')
            await expect(toggle).toHaveAttribute('aria-valuenow', '100')
            await expect(page.locator('.nav-panel')).toBeVisible()
            await expect(workspaceName).toBeHidden()
            await expect(areaLinks).toHaveCount(0)
            expect(await areas.boundingBox()).toEqual(railBounds)
            expect(await icon.boundingBox()).toEqual(iconBounds)
          }
        }

        await expect(logo).toHaveCount(1)
        await expect(logo).toBeInViewport()
        await checkIconAlignment(page)
        const rail = await colors(page.locator('.sidebar'))
        const panel = await colors(page.locator('.work-body'))
        expect(luminance(rail.fill)).toBeLessThan(luminance(panel.fill))
        if (theme === 'light') expect(luminance(panel.fill)).toBeLessThan(1)
        if (theme === 'dark') {
          expect(rail.fill).toBe('rgb(9, 9, 10)')
          expect(panel.fill).toBe('rgb(18, 18, 19)')
        }
        const line = theme === 'light' ? lightLine : 'rgb(26, 27, 29)'
        await expect(page.locator('.work-body')).toHaveCSS('border-top-color', line)
        await expect(page.locator('.topbar')).toHaveCSS('border-bottom-color', line)
        const railHover = sidebarHover[theme].fill
        if (layout.name === 'compact sidebar') {
          const activeModule = areas.locator('.rail-modules a[aria-current]')
          const activeColors = await colors(activeModule)
          expect(activeColors.ink).toBe('rgb(255, 255, 255)')
          expect(activeColors.fill).toBe('rgb(35, 35, 37)')
          await activeModule.hover()
          await expect(activeModule).toHaveCSS('cursor', 'default')
          expect(await colors(activeModule)).toEqual(activeColors)
          await expect(activeModule.locator('svg')).toHaveCSS('stroke', activeColors.ink)
          for (const link of await areas.locator('.rail-modules a:not([aria-current])').all()) {
            await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
            await link.hover()
            await expect(link).toHaveCSS('cursor', 'default')
            const ink = theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'
            const isAgent = await link.getAttribute('href') === '#agent'
            expect(await colors(link)).toEqual({ink, fill: isAgent ? 'rgba(0, 0, 0, 0)' : railHover})
            expect(contrast(ink, isAgent ? rail.fill : railHover)).toBeGreaterThanOrEqual(4.5)
            await expect(link).toHaveCSS('border-radius', '50%')
            if (isAgent) await expect(link.locator('.agent-blob path')).toHaveCSS('fill', dotFill)
            else await expect(link.locator('svg')).toHaveCSS('stroke', ink)
            expect(await colors(activeModule)).toEqual(activeColors)
            await activeModule.hover()
            await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
          }
        }
        if (theme === 'light') {
          expect(contrast(railHover, rail.fill)).toBeGreaterThanOrEqual(1.25)
        }
        if (layout.name !== 'compact sidebar') {
          const navigation = page.getByRole('navigation', {name: 'Primary navigation'})
          await checkNavigationColors(navigation.locator('[aria-current="page"]'),
            navigation.locator('.nav-link:not(.active, [data-nav-path="agent"])').first(), rail.fill, theme, 'sidebar')
          await agentLink.hover()
          await expect(agentLink).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
          await expect(agentLink.locator('.agent-blob path')).toHaveCSS('fill', dotFill)
          const groups = navigation.getByRole('region')
          for (const group of await groups.all()) {
            const toggle = group.getByRole('button')
            const firstLink = group.getByRole('link').first()
            if (layout.name === 'mobile') {
              await expect(group.getByRole('heading')).toHaveCSS('height', '44px')
              await expect(toggle).toHaveCSS('height', '44px')
            }
            await expect(firstLink).toBeVisible()
            await expect(firstLink).not.toHaveAttribute('data-tooltip')
            await firstLink.hover()
            await expect(firstLink).toHaveCSS('cursor', 'default')
            const resting = await colors(toggle)
            await expect(toggle).not.toHaveAttribute('data-tooltip')
            await toggle.hover()
            await expect(toggle).toHaveCSS('cursor', 'default')
            const hovered = await colors(toggle)
            if (isMobile) expect(hovered).toEqual(resting)
            else expect(hovered.ink).not.toBe(resting.ink)
            expect(hovered.fill).toBe('rgba(0, 0, 0, 0)')
            if (!isMobile) expect(hovered.ink).toBe(theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
            expect(contrast(hovered.ink, rail.fill)).toBeGreaterThanOrEqual(4.5)
            const label = toggle.locator('span')
            expect(await colors(label)).toEqual(hovered)
            await expect(label).toHaveCSS('box-shadow', 'none')
            await expect(toggle.locator('svg')).toHaveCSS('stroke', hovered.ink)
            await toggle.click()
            await expect(toggle).toHaveAttribute('aria-expanded', 'false')
            await expect(group.getByRole('link')).toHaveCount(0)
            if (layout.name === 'mobile') await expect(toggle).toHaveCSS('height', '44px')
            await toggle.hover()
            expect(await colors(toggle)).toEqual(hovered)
            expect(await colors(label)).toEqual(hovered)
            await expect(label).toHaveCSS('box-shadow', 'none')
            await expect(toggle.locator('svg')).toHaveCSS('stroke', hovered.ink)
            await toggle.press('Space')
            await expect(toggle).toHaveAttribute('aria-expanded', 'true')
            await expect(firstLink).toBeVisible()
          }
        }
        if (layout.name === 'desktop') {
          const panel = page.locator('.nav-panel')
          await expect(panel).toHaveCSS('border-inline-start-width', '0px')
          expect((await panel.boundingBox())!.x).toBe(0)
          const center = logoBox.x + logoBox.width / 2
          for (const icon of await panel.locator('.nav-link > svg:visible').all()) {
            const box = (await icon.boundingBox())!
            expect(box.x + box.width / 2).toBeCloseTo(center)
          }
          const firstIcon = (await panel.locator('.nav-link > svg').first().boundingBox())!
          for (const heading of await panel.locator('.nav-disclosure span').all()) {
            expect((await heading.boundingBox())!.x).toBeCloseTo(firstIcon.x)
          }
        }
        const guide = areas.getByRole('link', {name: 'Demo guide'})
        const profileButton = areas.getByRole('button', {name: 'Settings, currently ' + profile.name})
        const avatarColors = await colors(profileButton)
        const avatarBounds = await profileButton.boundingBox()
        const ringColor = theme === 'light' ? 'rgb(0, 131, 84)' : 'rgb(74, 222, 128)'
        const checkPresence = async (expanded: boolean, ring = expanded) => {
          await expect(profileButton).toHaveAttribute('aria-expanded',String(expanded))
          await expect.poll(() => profileButton.evaluate(el => {
            const dot = getComputedStyle(el, '::after')
            const arc = getComputedStyle(el.querySelector('.account-ring circle')!)
            return [dot.borderTopColor, dot.top, arc.stroke, arc.opacity, dot.opacity]
          })).toEqual([ringColor, (avatarBounds!.height - 8) + 'px', ringColor, ring ? '1' : '0', ring ? '0' : '1'])
        }
        await checkPresence(false)
        await profileButton.hover()
        await checkPresence(!isMobile, true)
        await expect(page.getByRole('tooltip')).toHaveCount(0)
        if (theme === 'light') {
          expect(avatarColors.fill).toBe(profile.lightAvatar)
          expect(contrast(avatarColors.ink, avatarColors.fill)).toBeGreaterThanOrEqual(4.5)
          expect(contrast(avatarColors.fill, rail.fill)).toBeGreaterThanOrEqual(3)
          expect(contrast(ringColor, rail.fill)).toBeGreaterThanOrEqual(1.5)
        }
        if (!isMobile) {
          await expect(page.getByRole('menu',{name:'Account'})).toBeVisible()
          await page.mouse.move(layout.width / 2, layout.height / 2)
          await checkPresence(false)
        }
        expect(await colors(profileButton)).toEqual(avatarColors)
        expect(await profileButton.boundingBox()).toEqual(avatarBounds)
        const restingGuide = await colors(guide)
        expect(contrast(restingGuide.ink, rail.fill)).toBeGreaterThanOrEqual(4.5)
        await checkTooltip(guide, 'Demo guide', 'right', theme)
        await checkPresence(false)
        const guideColors = {ink: theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)', fill: 'rgba(0, 0, 0, 0)'}
        expect(restingGuide.ink).not.toBe(guideColors.ink)
        expect(await colors(guide)).toEqual(isMobile ? restingGuide : guideColors)
        await expect(guide.locator('svg')).toHaveCSS('stroke', isMobile ? restingGuide.ink : guideColors.ink)
        const guideBounds = (await guide.boundingBox())!
        const profileBounds = (await profileButton.boundingBox())!
        const railBounds = (await areas.boundingBox())!
        if (layout.name === 'mobile') {
          const close = (await page.locator('.menu-close').boundingBox())!
          expect(close).toMatchObject({width: 44, height: 44})
          await checkIconFrames(page)
          // Reselecting the current profile keeps the catalog in place. A new profile starts at the top.
          expect(await page.evaluate(() => window.scrollY)).toBe(profile.id === 'ops' ? initialScroll : 0)
          expect(close.x).toBeCloseTo(profileBounds.x)
          expect(close.y + close.height / 2).toBeCloseTo(logoCenter, 1)
          expect(guideBounds.x).toBeLessThan(profileBounds.x)
          expect(profileBounds.y).toBeCloseTo(guideBounds.y)
          expect(profileBounds.x).toBeCloseTo(railBounds.width - guideBounds.x - guideBounds.width)
        } else expect(profileBounds.y - guideBounds.y - guideBounds.height).toBeCloseTo(8)
        expect(railBounds.y + railBounds.height - profileBounds.y - profileBounds.height).toBeLessThanOrEqual(20)
        const menu = page.getByRole('menu', {name: 'Account'})
        const switchUserItem = menu.getByRole('menuitem', {name:'Switch user'})
        const preferences = menu.getByRole('menuitem', {name: /^Settings$/})
        const signOut = menu.getByRole('menuitem', {name: 'Sign out'})
        const switcher = page.getByRole('dialog', {name: 'Settings'})
        const closeSwitcher = switcher.getByRole('button', {name: 'Close settings'})
        await profileButton.press('Enter')
        await expect(switchUserItem).toBeFocused()
        await expect(switchUserItem).toHaveAttribute('aria-expanded','false')
        await expect(page.getByRole('tooltip')).toHaveCount(0)
        await checkPresence(true)
        await expect(menu.getByRole('menuitem')).toHaveText(['Switch user', 'Settings', 'Sign out'])
        await expect(switchUserItem.locator('svg.lucide-users + .icon-label')).toHaveText('Switch user')
        await expect(preferences.locator('svg.lucide-settings + .icon-label')).toHaveText('Settings')
        await expect(signOut.locator('svg.lucide-log-out + .icon-label')).toHaveText('Sign out')
        await expect(switchUserItem.locator('.icon-label + svg.lucide-chevrons-up-down')).toBeVisible()
        await expect(menu).toBeInViewport({ratio: 1})
        await checkMobileControlHeights(page)
        const menuBox = (await menu.boundingBox())!
        expect(menuBox.y + menuBox.height).toBeLessThan(profileBounds.y)
        if (layout.name === 'mobile') expect(menuBox.x + menuBox.width).toBeCloseTo(profileBounds.x + profileBounds.width)
        await switchUserItem.press('ArrowUp')
        await expect(signOut).toBeFocused()
        await expect(signOut).toBeEnabled()
        await page.keyboard.press('Escape')
        await expect(profileButton).toBeFocused()
        await checkPresence(false)
        await expect(menu).toHaveCount(0)
        await profileButton.click()
        await expect(switchUserItem).toHaveCSS('outline-style','none')
        const menuRest = await colors(preferences)
        await preferences.hover()
        await checkPresence(true)
        await expect(menu).toHaveCSS('border-top-left-radius', '12px')
        await expect(menu).toHaveCSS('border-left-width', '1px')
        const menuInset = await preferences.evaluate(el => el.getBoundingClientRect().left -
          el.closest('.account-menu')!.getBoundingClientRect().left)
        await expect(preferences).toHaveCSS('border-radius', Math.max(0, 12 - menuInset) + 'px')
        const menuFill = (await colors(menu)).fill
        const highlight = await colors(preferences)
        if (isMobile) expect(highlight).toEqual(menuRest)
        else {
          expect(contrast(highlight.ink, highlight.fill)).toBeGreaterThanOrEqual(4.5)
          expect(highlight).toEqual(dropdownHover[theme])
        }
        if (theme === 'dark') {
          expect(menuFill).toBe(darkDropdown.surface)
          await expect(menu).toHaveCSS('border-top-color', darkDropdown.border)
        } else {
          expect(menuFill).toBe('rgb(255, 255, 255)')
          await expect(menu).toHaveCSS('border-top-color', lightLine)
        }
        await preferences.click()
        await expect(menu).toHaveCount(0)
        if (isMobile) {
          await expect(switcher.locator('.nav-link[aria-current="page"]')).toHaveCount(0)
          await expect(switcher.locator('.settings-panel')).toBeHidden()
          await switcher.getByRole('button', {name:'General', exact:true}).click()
        }
        await expect(switcher.getByRole('heading', {name: 'General'})).toBeVisible()
        const settingsPanel = switcher.locator('.settings-panel')
        await expect(switcher.locator('.settings-close')).not.toBeFocused()
        await expect(switcher).toHaveCSS('outline-style','none')
        await expect(settingsPanel).toHaveCSS('outline-style','none')
        const cardStyle = (card: Locator) => card.evaluate(el => {
          const {backgroundColor, border, borderRadius, boxShadow} = getComputedStyle(el)
          return {backgroundColor, border, borderRadius, boxShadow}
        })
        const generalCard = await cardStyle(settingsPanel.locator('.preferences-card'))
        const checkList = async (dividers = true) => {
          const list = settingsPanel.locator('.settings-list')
          expect(await cardStyle(list)).toEqual(generalCard)
          if (dividers) {
            const divider = await list.evaluate(el => getComputedStyle(el.children[1], '::before').borderTop)
            expect(divider).toBe(generalCard.border)
          }
        }
        const settingsScroll = layout.name === 'mobile' ? page.locator('html') : settingsPanel
        if (layout.name === 'mobile') await expect(settingsPanel).toHaveCSS('overflow-y', 'visible')
        else await checkScrollInset(settingsPanel)
        const checkSettingsPicker = async (name: string) => {
          const picker = switcher.getByRole('combobox', {name, exact: true})
          await picker.click()
          await expect(settingsPanel.locator('select:open')).toHaveCount(1)
          await expect(settingsScroll).toHaveCSS('overflow-y', layout.name === 'mobile' ? 'hidden' : 'auto')
          await page.keyboard.press('Escape')
          await expect(settingsScroll).toHaveCSS('overflow-y', 'auto')
        }
        await expect(switcher.getByText('Compact sidebar')).toHaveCount(0)
        await expect(switcher.locator('#settings-sections button').filter({hasText:'Key bindings'})).toHaveCount(isMobile ? 0 : 1)
        await checkSettingsPicker('Default home view')
        if (layout.name === 'mobile') {
          expect(await switcher.boundingBox()).toEqual({x: 0, y: 0, width: layout.width, height: layout.height})
          await expect(switcher.locator('.settings-content h2')).toHaveCSS('font-size', '20px')
          await expect(switcher.locator('.setting-toggle-row strong').first()).toHaveCSS('font-size', '14px')
          await expect(switcher.locator('.setting-toggle-row small').first()).toHaveCSS('font-size', '12px')
          const generalRows = switcher.locator('.preferences-card .setting-toggle-row')
          await expect(generalRows).toHaveCount(2)
          await expect(generalRows.last().getByRole('switch',{name:'Automatically convert emoji names'})).toBeChecked()
          await expect(generalRows.first().locator('strong')).toHaveText('Default home view')
          await expect(generalRows.first().locator('small')).toHaveText('Where you start when you open this profile.')
          await checkMobileSettingsRow(generalRows.first(), true)
          await checkSettingsAlignment(switcher, '.preferences-card .setting-toggle-row')
        }
        if (layout.name === 'mobile') await switcher.getByRole('button', {name: 'Back to Settings', exact: true}).click()
        const search = switcher.getByRole('searchbox', {name: 'Search settings'})
        await expect(switcher.getByText('Preferences', {exact: true})).toBeVisible()
        await expect(switcher.getByText('Account', {exact: true})).toBeVisible()
        await expect(switcher.getByText('Workspace settings', {exact: true})).toHaveCount(profile.admin ? 1 : 0)
        await expect(switcher.getByRole('button', {name: 'Roles', exact: true})).toHaveCount(profile.admin ? 1 : 0)
        await expect(switcher.getByRole('button', {name: 'Delegate', exact: true})).toHaveCount(profile.admin ? 1 : 0)
        await expect(switcher.getByRole('heading', {name:'Agent', exact:true})).toBeVisible()
        await expect(switcher.getByRole('button', {name:'Skills', exact:true})).toBeVisible()
        await expect(switcher.getByRole('button', {name: 'Workspace model', exact: true})).toHaveCount(profile.admin ? 1 : 0)
        await expect(page.locator('.sidebar [href="#admin"]')).toHaveCount(0)
        await checkControlAlignment(page)
        if (layout.name === 'mobile') {
          const tabs = switcher.locator('.settings-nav .nav-link')
          for (const tab of await tabs.all()) await expect(tab).toHaveCSS('height', '44px')
          await expect(search).toHaveCSS('height', '44px')
        }
        const activeTab = switcher.locator('.nav-link.active')
        const inactiveTab = switcher.locator('.nav-link:not(.active)').first()
        if (isMobile) await expect(activeTab).toHaveCount(0)
        else await expect(activeTab).toHaveCSS('font-weight', await inactiveTab.evaluate(el => getComputedStyle(el).fontWeight))
        const tabRest = await colors(inactiveTab)
        await inactiveTab.hover()
        expect(await colors(inactiveTab)).toEqual(isMobile ? tabRest : {...sidebarHover[theme], fill: generalCard.backgroundColor})
        await checkFieldFocus(search)
        await expect(switcher.locator('.settings-search > svg')).toHaveCSS('color',theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
        const backToSettings = async () => {
          if (layout.name === 'mobile') await switcher.getByRole('button', {name: 'Back to Settings', exact: true}).click()
        }
        if (layout.name === 'mobile') {
          await switcher.getByRole('button', {name: 'Appearance', exact: true}).click()
          const appearance = switcher.locator('.preferences-card .setting-toggle-row')
          await expect(appearance.locator('strong')).toHaveText(['Theme'])
          await expect(appearance.first().locator('small')).toHaveText('Choose the color scheme for this browser.')
          for (const setting of await appearance.all()) await checkMobileSettingsRow(setting, true)
          await expect(switcher.getByLabel('Display density')).toHaveCount(0)
          await checkSettingsPicker('Theme')
          await checkSettingsAlignment(switcher, '.preferences-card .setting-toggle-row')
          await backToSettings()
        }
        await switcher.getByRole('button', {name: 'Profile', exact: true}).click()
        await expect(switcher.locator('.account-profile .setting-toggle-row strong')).toHaveText([
          'Profile photo', 'Full name', 'Email', 'Phone number', 'Role', 'Workspace',
        ])
        await expect(switcher.getByRole('button', {name: 'Save changes'})).toBeDisabled()
        await checkMobileControlHeights(page)
        await checkIconFrames(page)
        const profileRows = switcher.locator('.account-profile .setting-toggle-row')
        await expect(profileRows.first().locator('small')).toHaveText('JPG, PNG or WebP up to 5 MB')
        await checkMobileSettingsRow(profileRows.first(), true)
        for (const row of (await profileRows.all()).slice(1)) await checkMobileSettingsRow(row)
        await checkSettingsAlignment(switcher, '.account-profile .setting-toggle-row, .profile-actions > span')
        const phone = switcher.getByLabel('Phone number')
        await phone.fill('5131550123')
        await expect(phone).toHaveAccessibleDescription('Please enter a valid phone number.')
        await expect(switcher.getByRole('button', {name: 'Save changes'})).toBeDisabled()
        await phone.clear()
        await expect(switcher.locator('.profile-phone-error')).toHaveCount(0)
        const accountPanel = switcher.locator('.settings-panel')
        expect(await accountPanel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        await backToSettings()
        await search.fill('passkeys')
        await switcher.getByRole('button', {name: 'Security & access', exact: true}).click()
        await expect(switcher.getByRole('heading', {name: 'Sessions', exact: true})).toBeVisible()
        await expect(switcher.locator('.session-row')).toHaveCount(3)
        const securityRows = switcher.locator('.account-security .setting-toggle-row')
        await expect(securityRows).toHaveCount(5)
        for (const row of await securityRows.all()) await checkMobileSettingsRow(row, true)
        await expect(switcher.locator('.session-row small').nth(1)).toContainText('Last seen about 16 hours ago')
        await checkSettingsAlignment(switcher, '.account-security header, .session-device, .security-note')
        for (const row of await switcher.locator('.session-details').all()) {
          const gap = await row.evaluate(el => getComputedStyle(el).columnGap)
          expect(gap).toBe(layout.width < 360 ? '12px' : layout.width <= 760 ? '20px' : '24px')
          expect(await row.locator('span + span').evaluate(el => getComputedStyle(el,'::before').width)).toBe(gap)
        }
        const session = switcher.getByText('Current session', {exact: true})
        await expect(session).toBeVisible()
        const green = theme === 'light' ? 'rgb(0, 131, 84)' : 'rgb(74, 222, 128)'
        await expect(session).toHaveCSS('color', green)
        expect(await session.evaluate(el => getComputedStyle(el, '::before').backgroundColor)).toBe(green)
        const label = (await session.boundingBox())!
        const location = (await switcher.locator('.session-current + span').boundingBox())!
        expect(label.y + label.height / 2).toBeCloseTo(location.y + location.height / 2, 0)
        await expect(switcher.getByText('No passkeys registered')).toBeVisible()
        for (const name of ['Revoke all', 'New passkey']) {
          await expect(switcher.getByRole('button', {name, exact: true})).toBeDisabled()
        }
        expect(await accountPanel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        await backToSettings()
        await search.fill('permissions')
        await expect(switcher.getByRole('button', {name: 'Users', exact: true})).toHaveCount(profile.admin ? 1 : 0)
        if (!profile.admin) await expect(switcher.getByText('No settings found')).toBeVisible()
        await search.fill('switch')
        await expect(switcher.getByRole('button', {name:'Switch user'})).toHaveCount(0)
        await search.clear()
        const closeRest = await colors(closeSwitcher)
        await closeSwitcher.hover()
        expect(await colors(closeSwitcher)).toEqual(isMobile ? closeRest : controlHover[theme])
        await checkIconFrames(page)
        const restingFill = generalCard.backgroundColor
        const switcherAvatars = new Map<string, {text: string; ink: string; fill: string}>()
        await closeSwitcher.click()
        const users = await openUserSwitcher(page)
        await expect(users).toBeInViewport({ratio:1})
        const rows = users.getByRole('menuitemradio')
        await expect(rows.locator('strong')).toHaveText(['Alex Morgan', 'Kevin McCarthy', 'Kyle McCarthy'])
        await expect(rows.locator('small')).toHaveText(['Operations', 'Workspace admin', 'Finance'])
        await expect(users.getByRole('menuitemradio', {checked:true})).toContainText(profile.name)
        const menuSurface = (await colors(users)).fill
        for (const row of await rows.all()) {
          await expect(row).toBeInViewport({ratio:1})
          const avatar = row.locator('.avatar')
          const name = await row.locator('strong').innerText()
          const initials = await colors(avatar)
          if (name === profile.name) expect(initials).toEqual(avatarColors)
          expect(contrast(initials.ink, initials.fill)).toBeGreaterThanOrEqual(4.5)
          switcherAvatars.set(name, {text:await avatar.innerText(), ...initials})
          if (!isMobile) await row.hover()
          const fill = (await colors(row)).fill
          for (const label of await row.locator('strong, small').all()) {
            expect(contrast((await colors(label)).ink, fill === 'rgba(0, 0, 0, 0)' ? menuSurface : fill)).toBeGreaterThanOrEqual(4.5)
          }
          await expect(avatar).toHaveCSS('box-shadow', 'none')
          expect(await colors(avatar)).toEqual(initials)
        }
        await page.keyboard.press('Escape')
        await expect(users).toBeHidden()
        await expect(switchUserItem).toBeFocused()
        await menu.getByRole('menuitem', {name:'Settings', exact:true}).click()
        if (profile.admin) {
          await switcher.getByRole('button', {name: 'Delegate', exact: true}).click()
          await checkMobileControlHeights(page)
          await checkSettingsPicker('Workspace user')
          await checkSettingsPicker('Unit')
          await checkDelegationFields(switcher.locator('form'))
          if (layout.name === 'mobile') await switcher.getByRole('button', {name: 'Back to Settings', exact: true}).click()
          await switcher.getByRole('button', {name: 'Roles', exact: true}).click()
          await expect(switcher.locator('.mg-person strong')).toHaveText(['Finance', 'Operations', 'Workspace admin'])
          await checkCountSpacing(switcher)
          await checkList()
          await expect(switcher.locator('.mg-person').first()).toHaveCSS('background-color', restingFill)
          if (layout.name === 'mobile') {
            for (const row of await switcher.locator('.mg-person').all()) {
              await checkMobileSettingsRow(row)
              await expect(row.locator('.mg-role-count')).toHaveCSS('height', '44px')
            }
          }
          for (const [role, person] of [['Operations', 'Alex Morgan'], ['Finance', 'Kyle McCarthy'], ['Workspace admin', 'Kevin McCarthy']]) {
            const count = switcher.getByRole('button', {name: '1 user assigned to ' + role, exact: true})
            await count.press('Enter')
            await expect(switcher.getByRole('heading', {name: `Users assigned to "${role}" role`, exact: true})).toBeVisible()
            await expect(switcher.locator('.mg-person strong')).toHaveText([person])
            await expect(switcher.locator('.mg-person small')).toHaveCount(0)
            await expect(switcher.locator('.mg-person .mg-remove')).toHaveCount(0)
            await expect(switcher.getByRole('button', {name: 'permissions for ' + person})).toBeVisible()
            await checkIconFrames(page)
            await checkMobileUserRow(switcher.locator('.mg-person'))
            const avatar = switcher.locator('.mg-person .avatar')
            expect({text: await avatar.innerText(), ...await colors(avatar)}).toEqual(switcherAvatars.get(person))
            await switcher.getByRole('button', {name: 'Back to Roles'}).click()
            await expect(count).toBeFocused()
          }
          const addRole = switcher.getByRole('button', {name: 'Add role', exact: true})
          await checkMobileSettingsRow(addRole)
          await addRole.press('Enter')
          const roleForm = switcher.getByRole('form', {name: 'Add role'})
          await expect(roleForm.getByLabel('Role name')).toBeFocused()
          await checkPermissionRows(roleForm)
          await checkSettingsAlignment(switcher, '.mg-add-user > header h3, .mg-add-user > header small, .mg-add-footer small, .mg-permission-list legend, .mg-permission-list .setting-toggle-row')
          const read = roleForm.getByRole('group', {name: 'Read access'})
          const write = roleForm.getByRole('group', {name: 'Write access'})
          await expect(read.locator('legend')).toBeVisible()
          await expect(write.locator('legend')).toBeVisible()
          const models = roleForm.getByRole('group',{name:'Model access'})
          const draft = roleForm.getByRole('switch',{name:'Draft modules'})
          await expect(models.getByRole('switch', {name: 'codename model'})).not.toBeChecked()
          await expect(models.getByRole('switch', {name: 'Workspace model'})).not.toBeChecked()
          await expect(draft).not.toBeChecked()
          await draft.click()
          await expect(models.locator('[aria-checked=true]')).toHaveCount(0)
          await draft.click()
          const peopleAccess = roleForm.getByRole('group', {name:'People',exact:true})
          await expect(peopleAccess.getByRole('switch')).toHaveCount(6)
          await expect(peopleAccess.getByRole('switch', {name:'Edit org chart'})).toBeDisabled()
          await expect(read.getByRole('switch')).toHaveCount(1)
          await expect(write.getByRole('switch')).toHaveCount(5)
          await expect(write.getByRole('switch', {name: 'Manage user access'})).toBeDisabled()
          const financeAccess = read.getByRole('switch', {name: 'View finance dashboard'})
          const reviews = write.getByRole('switch', {name: 'Review purchases'})
          await expect(reviews).toBeDisabled()
          await financeAccess.press('Space')
          await reviews.click()
          await expect(reviews).toBeChecked()
          await financeAccess.click()
          await expect(reviews).not.toBeChecked()
          await expect(reviews).toBeDisabled()
          await checkControlAlignment(page)
          expect(await roleForm.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
          await switcher.getByRole('button', {name: 'Back to Roles'}).click()
          await expect(addRole).toBeFocused()
          await expect(switcher.locator('.mg-person small')).toHaveText(['1 user assigned', '1 user assigned', '1 user assigned'])
          await expect(switcher.getByRole('button', {name: 'Remove role Workspace admin'})).toHaveCount(0)
          await expect(switcher.getByRole('button', {name: 'Edit permissions for Workspace admin'})).toHaveCount(0)
          for (const roleName of ['Operations', 'Finance']) {
            const editDefault = switcher.getByRole('button', {name: 'Edit permissions for ' + roleName})
            await checkTooltip(editDefault, 'Edit permissions for ' + roleName, 'auto', theme)
            await editDefault.press('Enter')
            const defaultForm = switcher.getByRole('form', {name: 'Edit role ' + roleName})
            await expect(defaultForm.getByLabel('Role name')).toHaveValue(roleName)
            await checkPermissionRows(defaultForm)
            await expect(defaultForm.getByRole('switch', {name: 'Manage user access'})).toBeDisabled()
            const save = defaultForm.getByRole('button', {name: 'Save role'})
            await expect(save).toBeDisabled()
            const change = defaultForm.getByRole('switch', {name: roleName === 'Operations' ? 'Request materials' : 'Review purchases'})
            await expect(change).toBeChecked()
            await change.press('Space')
            await expect(save).toBeEnabled()
            expect(await defaultForm.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
            await editDefault.click()
            await expect(defaultForm).toHaveCount(0)
            const trash = switcher.getByRole('button', {name: 'Remove role ' + roleName})
            await trash.click()
            const modal = page.getByRole('dialog', {name: `Remove "${roleName}" role?`, exact: true})
            await checkDialogScroll(modal)
            await expect(modal).toContainText('1 current user is assigned')
            await expect(modal).toContainText('Reassign this user')
            await expect(modal.getByRole('combobox')).toHaveCount(0)
            await expect(modal.getByRole('button', {name: 'Remove role'})).toHaveCount(0)
            const viewUsers = modal.getByRole('button', {name: 'View users'})
            await expect(viewUsers).toBeEnabled()
            await modal.getByRole('button', {name: 'Cancel'}).click()
            await expect(trash).toBeFocused()
            await trash.press('Enter')
            await viewUsers.press('Enter')
            await expect(modal).toHaveCount(0)
            await expect(switcher.getByRole('heading', {name: `Users assigned to "${roleName}" role`, exact: true})).toBeVisible()
            await expect(switcher.locator('.mg-person strong')).toHaveText([roleName === 'Operations' ? 'Alex Morgan' : 'Kyle McCarthy'])
            await switcher.getByRole('button', {name: 'Back to Roles'}).click()
          }
          await addRole.click()
          await roleForm.getByLabel('Role name').fill('Purchasing lead')
          await addRole.click()
          const editRole = switcher.getByRole('button', {name: 'Edit permissions for Purchasing lead'})
          await editRole.press('Enter')
          await expect(editRole).toHaveAttribute('aria-expanded', 'true')
          const editor = switcher.getByRole('form', {name: 'Edit role Purchasing lead'})
          const saveRole = editor.getByRole('button', {name: 'Save role'})
          await expect(saveRole).toBeDisabled()
          await editor.getByLabel('Role name').fill('Buyer')
          await editor.getByRole('group', {name: 'Write access'}).getByRole('switch', {name: 'Request materials'}).click()
          await checkControlAlignment(page)
          expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
          await saveRole.click()
          const removeRole = switcher.getByRole('button', {name: 'Remove role Buyer'})
          await expect(switcher.locator('.mg-person strong')).toHaveText(['Buyer', 'Finance', 'Operations', 'Workspace admin'])
          await expect(switcher.locator('.mg-person small').first()).toHaveText('0 users assigned')
          await switcher.getByRole('button', {name: '0 users assigned to Buyer'}).click()
          await expect(switcher.getByRole('status')).toHaveText('No users are assigned to this role.')
          await switcher.getByRole('button', {name: 'Back to Roles'}).click()
          await switcher.getByRole('button', {name: 'Edit permissions for Buyer'}).click()
          await expect(switcher.getByRole('switch', {name: 'Request materials'})).toBeChecked()
          await switcher.getByRole('button', {name: 'Edit permissions for Buyer'}).click()
          await checkIconFrames(page)
          await removeRole.click()
          const confirmation = page.getByRole('dialog', {name: 'Remove "Buyer" role?', exact: true})
          await expect(confirmation).toContainText('0 current users')
          await expect(confirmation.getByRole('button', {name: 'View users'})).toHaveCount(0)
          await expect(confirmation.getByRole('combobox')).toHaveCount(0)
          await page.mouse.click(2, 2)
          await expect(confirmation).toBeVisible()
          await confirmation.getByRole('button', {name: 'Cancel'}).click()
          await expect(removeRole).toBeFocused()
          await removeRole.press('Enter')
          await confirmation.getByRole('button', {name: 'Remove role'}).click()
          await expect(removeRole).toHaveCount(0)
          await expect(addRole).toBeFocused()
          if (layout.name === 'mobile') await switcher.getByRole('button', {name: 'Back to Settings', exact: true}).click()
          await switcher.getByRole('button', {name: 'Users', exact: true}).click()
          const heading = switcher.getByRole('heading', {name: 'Users', exact: true})
          await checkControlAlignment(page)
          const addUser = switcher.getByRole('button', {name: 'Add user', exact: true})
          await checkMobileSettingsRow(addUser)
          await addUser.locator('svg').click()
          const form = switcher.getByRole('form', {name: 'Add user'})
          await expect(form).toBeVisible()
          const email = form.getByRole('textbox', {name: 'Email address'})
          const nameInput = form.getByRole('textbox', {name: 'Full name'})
          await expect(nameInput).toBeFocused()
          await checkMobileControlHeights(page)
          await nameInput.fill('Sample Person')
          await nameInput.press('Tab')
          await expect(email).toBeFocused()
          await email.fill('sample@example.com')
          const role = form.getByRole('combobox', {name: 'Role'})
          await expect(role.locator('option')).toHaveText(['Finance', 'Operations', 'Workspace admin'])
          await expect(role).toHaveValue('operations')
          await checkSettingsPicker('Role')
          await role.selectOption('admin')
          await checkUserGroups(form, 'Workspace admin')
          await expect(form.getByRole('switch', {name: 'Manage user access'})).toBeDisabled()
          await role.selectOption('finance')
          await checkUserGroups(form, 'Finance')
          const dashboard = form.getByRole('switch', {name: 'View finance dashboard'})
          await expect(dashboard).toHaveCSS('height', isMobile ? '24px' : '20px')
          await expect(dashboard).toHaveCSS('width', isMobile ? '44px' : '36px')
          await dashboard.click()
          await expect(form.getByRole('switch', {name: 'Review purchases'})).toBeDisabled()
          await role.selectOption('operations')
          await expect(form.getByRole('switch', {name: 'Request materials'})).toBeChecked()
          await checkUserGroups(form, 'Operations')
          await switcher.getByRole('button', {name: 'Back to Users'}).press('Enter')
          await expect(heading).toBeVisible()
          await expect(addUser).toBeFocused()
          await checkList()
          const users = switcher.locator('.mg-person')
          await expect(users).toHaveCount(switcherAvatars.size)
          await expect(users.locator('strong')).toHaveText(['Alex Morgan', 'Kevin McCarthy', 'Kyle McCarthy'])
          await expect(users.locator('small')).toHaveText(['Operations', 'Workspace admin', 'Finance'])
          await checkIconFrames(page)
          await expect(switcher.getByRole('form')).toHaveCount(0)
          for (const user of await users.all()) {
            await checkMobileUserRow(user)
            const name = await user.locator('strong').innerText()
            const avatar = user.locator('.avatar')
            const action = user.getByRole('button', {name: 'permissions for ' + name})
            await heading.hover()
            expect((await colors(user)).fill).toBe(restingFill)
            await expect(action.locator('svg')).toBeVisible()
            await expect(action).toHaveText('')
            const trash = user.getByRole('button', {name: 'Remove ' + name + ' from workspace'})
            expect((await trash.boundingBox())!.x).toBeGreaterThan((await action.boundingBox())!.x)
            if (name === profile.name) {
              await expect(trash).toBeDisabled()
              await checkTooltip(trash, 'You cannot remove your own account.', 'auto', theme)
            }
            else {
              const normal = await colors(trash)
              await trash.hover()
              expect((await colors(trash)).fill === normal.fill).toBe(isMobile)
              expect((await colors(user)).fill).toBe(restingFill)
              await trash.click()
              const confirm = page.getByRole('dialog', {name: `Remove "${name}" from workspace?`, exact: true})
              await expect(confirm).toBeVisible()
              await checkDialogScroll(confirm)
              const box = (await confirm.boundingBox())!
              expect(Math.abs(box.x * 2 + box.width - layout.width)).toBeLessThan(2)
              expect(Math.abs(box.y * 2 + box.height - layout.height)).toBeLessThan(2)
              await expect(confirm.locator('.close-button')).toHaveCSS('border-radius', '50%')
              await expect(confirm.getByRole('button', {name: 'Cancel'})).toHaveCSS('border-radius', '6px')
              await page.mouse.click(2, 2)
              await expect(page.locator('dialog[open]')).toHaveCount(2)
              await confirm.getByRole('button', {name: 'Cancel'}).click()
              await expect(trash).toBeFocused()
            }
            const roleColors = await colors(user.locator('small'))
            const buttonColors = await colors(action)
            await user.locator('strong').click()
            await expect(action).toHaveAttribute('aria-expanded', 'false')
            expect((await colors(user)).fill).toBe(restingFill)
            expect(await colors(user.locator('small'))).toEqual(roleColors)
            expect(await colors(action)).toEqual(buttonColors)
            await action.hover()
            const hovered = await colors(action)
            if (isMobile) expect(hovered).toEqual(buttonColors)
            else {
              expect(hovered.fill).not.toBe(buttonColors.fill)
              expect(contrast(hovered.ink, hovered.fill)).toBeGreaterThanOrEqual(4.5)
            }
            expect((await colors(user)).fill).toBe(restingFill)
            expect(await user.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
            expect({text: await avatar.innerText(), ...await colors(avatar)}).toEqual(switcherAvatars.get(name))
            await action.click()
            await expect(action).toHaveAttribute('aria-expanded', 'true')
            const userEditor = switcher.getByRole('form', {name: 'Permissions for ' + name})
            await expect(userEditor).toBeVisible()
            await checkUserGroups(userEditor, await user.locator('small').innerText())
            await heading.hover()
            expect((await colors(user)).fill).toBe(restingFill)
            const activeAction = await colors(action)
            expect(activeAction.ink).toBe('rgb(255, 255, 255)')
            expect(activeAction.fill).not.toBe(hovered.fill)
            expect(contrast(activeAction.ink, activeAction.fill)).toBeGreaterThanOrEqual(4.5)
            await expect(avatar).toHaveCSS('box-shadow', 'none')
            expect({text: await avatar.innerText(), ...await colors(avatar)}).toEqual(switcherAvatars.get(name))
            if (name === profile.name) await expect(switcher.getByRole('switch').first()).toBeDisabled()
            await action.hover()
            expect((await colors(user)).fill).toBe(restingFill)
            expect(await colors(action)).toEqual(activeAction)
            await action.press('Enter')
            await expect(switcher.getByRole('form')).toHaveCount(0)
          }
          await switcher.getByRole('button', {name: 'Edit permissions for Alex Morgan'}).click()
          const row = switcher.locator('.setting-toggle-row').filter({hasText: 'Request materials'})
          const control = row.getByRole('switch')
          await expect(control).toHaveCSS('background-color', theme === 'light' ? 'rgb(20, 92, 204)' : 'rgb(145, 190, 255)')
          const save = switcher.getByRole('button', {name: 'Save permissions'})
          await expect(save).toBeDisabled()
          const inactive = await colors(save)
          const channels = inactive.fill.match(/\d+/g)!.map(Number)
          expect(Math.max(...channels) - Math.min(...channels)).toBeLessThan(12)
          await expect(save.locator('.checkmark')).toHaveCount(0)
          const roleField = switcher.getByRole('form', {name: 'Permissions for Alex Morgan'}).locator('.mg-role-field')
          const selector = roleField.getByRole('combobox', {name: 'Role'})
          await expect(selector.locator('option')).toHaveText(['Finance', 'Operations'])
          const openSelector = roleField.locator('select:open')
          await roleField.getByText('Role', {exact: true}).click()
          await expect(openSelector).toHaveCount(0)
          await roleField.click({position: {x: 2, y: 2}})
          await expect(openSelector).toHaveCount(0)
          await checkSettingsPicker('Role')
          await expect(selector).toHaveValue('operations')
          const wasChecked = await control.isChecked()
          const helpText = row.locator('small').first()
          await expect(helpText).toHaveText('Manage preferred suppliers and submit purchase requests.')
          await expect(control).toHaveAccessibleDescription('Manage preferred suppliers and submit purchase requests.')
          for (const target of [row.locator('strong'), helpText]) {
            await target.hover()
            await expect(target).not.toHaveCSS('cursor', 'pointer')
            await target.click()
            expect(await control.isChecked()).toBe(wasChecked)
          }
          await row.click({position: {x: 3, y: 3}})
          expect(await control.isChecked()).toBe(wasChecked)
          await control.hover()
          await expect(control).toHaveCSS('cursor', 'default')
          const track = (await control.boundingBox())!
          await control.click({position: {x: track.width - 5, y: track.height / 2}})
          expect(await control.isChecked()).toBe(!wasChecked)
          await expect(save).toBeEnabled()
          await expect.poll(async () => (await colors(save)).fill).not.toBe(inactive.fill)
          await control.press('Space')
          expect(await control.isChecked()).toBe(wasChecked)
          await expect(save).toBeDisabled()
          await expect.poll(() => colors(save)).toEqual(inactive)
        }
        await page.keyboard.press('Escape')
        await expect(switcher).toHaveCount(0)
        await guide.press('Enter')
        await expect(page.getByRole('heading', {name: 'Demo guide', level: 1})).toBeVisible()
        await expect(page.locator('#main-content .ui-page-header')).toHaveText('Demo guide')
        const walkthrough = page.locator('.guide-panel').first()
        await expect(walkthrough.getByRole('heading', {name: 'A five-minute purchasing walkthrough'})).toBeVisible()
        await expect(walkthrough.locator('svg')).toHaveCount(0)
        if (layout.name === 'mobile') await page.getByRole('button', {name: 'Open navigation'}).click()
        await expect(guide).toHaveAttribute('aria-current', 'page')
        await expect(guide.locator('svg')).toBeVisible()
        await profileButton.hover()
        expect(await colors(guide)).toEqual(guideColors)
        if (layout.name === 'compact sidebar') {
          await expect(areas.locator('.rail-modules [aria-current]')).toHaveCount(0)
          await areas.getByRole('link', {name: 'Material sourcing'}).press('Enter')
        } else {
          await page.getByRole('link', {name: 'Material sourcing', exact: true}).click()
        }
        await expect(page.getByRole('heading', {name: 'Material sourcing', exact: true})).toBeVisible()
        if (isMobile) await page.getByRole('button', {name: 'Open navigation'}).click()
        await profileButton.click()
        if (layout.name === 'compact sidebar') await signOut.press('Enter')
        else await signOut.click()
        await expect(page).toHaveURL(new URL('./', page.url()).href)
        await expect(page.getByRole('heading', {name:'Manufacturing orchestration.', exact:true})).toBeVisible()
        expect(await page.evaluate(() => sessionStorage.getItem('forgeworks.session.user.v1'))).toBeNull()
        expect(errors).toEqual([])
      })

      test('Workspace views / ' + scenario, {tag:'@chromium-layout'}, async ({page}) => {
        const errors = await prepareLayout(page)
        await page.addInitScript(id => sessionStorage.setItem('forgeworks.session.user.v1', id), profile.id)
        const areas = page.getByRole('navigation', {name: 'Workspace areas'})
        if (layout.name === 'compact sidebar') {
          await page.goto('./dashboard.html#catalog')
          const sidebar = page.getByRole('separator', {name: 'Resize sidebar'})
          await sidebar.press('Enter')
          await expect(sidebar).toHaveAttribute('aria-valuenow', '0')
          // The ARIA value changes before the layout reaches the compact edge.
          await expect.poll(() => page.locator('.work-body').evaluate(el => el.getAnimations().length)).toBe(0)
        }
        const routes: [string, string][] = [
          ['catalog', 'Material sourcing'], ['catalog/al-plate', 'Aluminum plate'],
          ['orders', 'Purchase orders'], ['orders/REQ-1043', 'Purchase request'],
          ['orders/REQ-1041', 'Purchase order'], ['suppliers', 'Supplier directory'],
          ['inbox', 'Notifications'], ['guide', 'Demo guide'],
          ['finance', profile.finance ? 'Overview' : 'Access restricted'],
          ['agent', 'Agent'],
          ['approvals', profile.finance ? 'Purchase approvals' : 'Access restricted'],
          ['org-chart', profile.admin ? 'Org chart' : 'Access restricted'],
          ['onboarding', profile.admin ? 'Onboarding' : 'Access restricted'],
          ['hiring', profile.admin ? 'Hiring' : 'Access restricted'],
          ['time-tracking', profile.admin ? 'Time tracking' : 'Access restricted'],
          ['employees', profile.admin ? 'Employees' : 'Access restricted'],
        ]
        for (const [route, title] of routes) {
          await test.step(route, async () => {
            if (route === 'inbox') {
              const bell = page.locator('.bell-button')
              await checkTooltip(bell, 'Notifications', 'left', theme)
              await expect(bell).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
              await bell.click()
              await page.mouse.move(0, 0)
              await expect(bell).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
              if (layout.name !== 'mobile') {
                await expect(bell).toHaveAttribute('aria-expanded', 'true')
                const panel = page.locator('.inbox-panel')
                await expect(panel.getByRole('heading', {name: title})).toBeVisible()
                await expect(page).toHaveURL(/#suppliers$/)
                await expect(page.getByRole('heading', {name: 'Supplier directory', level: 1})).toBeVisible()
                await bell.hover()
                const card = panel.locator('.notice-copy').first()
                await expect(card).toBeVisible()
                const notice = panel.locator('.notice-list article').first()
                const border = await notice.evaluate(el => getComputedStyle(el).borderColor)
                const fill = (await colors(notice)).fill
                await card.hover()
                await expect(notice).toHaveCSS('border-color', border)
                const hoverFill = (await colors(notice)).fill
                expect(hoverFill).not.toBe(fill)
                if (theme === 'light') expect(contrast(hoverFill, fill)).toBeGreaterThanOrEqual(1.25)
                for (const label of [card, card.locator('.notice-destination'), notice.locator('time')]) {
                  expect(contrast((await colors(label)).ink, hoverFill)).toBeGreaterThanOrEqual(4.5)
                }
                await expect(card).toHaveCSS('outline-style', 'none')
                await expect(card).not.toBeFocused()
                const primary = (await page.locator('.work-body').boundingBox())!
                const side = (await panel.boundingBox())!
                const icon = (await bell.boundingBox())!
                await expect(bell.locator('.lucide-chevron-up')).toHaveCSS('opacity', '1')
                await expect(panel.locator('.inbox-header .lucide-bell')).toHaveCount(0)
                const glyph = (await panel.locator('.inbox-header .inbox-tools').boundingBox())!
                const titleBox = (await panel.locator('h2').boundingBox())!
                expect(titleBox.x).toBeCloseTo((await card.locator('strong').boundingBox())!.x)
                expect(glyph.y + glyph.height / 2).toBeCloseTo(titleBox.y + titleBox.height / 2)
                expect(side.x + side.width - glyph.x - glyph.width).toBeCloseTo((await notice.boundingBox())!.x - side.x)
                expect(side.y).toBeCloseTo(primary.y)
                expect(side.height).toBeCloseTo(primary.height)
                expect(side.x - primary.x - primary.width).toBeCloseTo(8, 0)
                expect(icon.x).toBeGreaterThan(side.x + side.width / 2)
                expect(icon.y + icon.height).toBeLessThan(side.y)
                await checkIconAlignment(page)
                await page.keyboard.press('Escape')
                await expect(panel).toBeHidden()
                await expect(bell.locator('.bell-symbol')).toHaveCSS('opacity', '1')
                await expect(bell).toBeFocused()
                return
              }
              await expect(bell).toHaveAttribute('aria-current', 'page')
              const closeIcon = bell.locator('.lucide-x')
              await expect(closeIcon).toHaveCSS('opacity', '1')
              await expect(closeIcon).toHaveCSS('width', '16px')
              await expect(closeIcon).toHaveCSS('height', '16px')
              const row = page.locator('.inbox-controls')
              const controls = (await row.locator('.inbox-tools').boundingBox())!
              const bounds = (await row.boundingBox())!
              expect(controls.x + controls.width).toBeCloseTo(bounds.x + bounds.width)
              expect(controls.y + controls.height / 2).toBeCloseTo(bounds.y + bounds.height / 2)
              await expect(areas.locator('.rail-modules [aria-current]')).toHaveCount(0)
            } else if (layout.name === 'compact sidebar' && !route.includes('/') && route !== 'guide' && title !== 'Access restricted') {
              await areas.getByRole('link', {name: title, exact: true}).click()
              await expect(page.locator('.sidebar-resizer')).toHaveAttribute('aria-valuenow', '0')
            } else await page.goto('./dashboard.html#' + route)
            if (layout.name === 'compact sidebar' && title !== 'Access restricted' && !['guide', 'inbox'].includes(route)) {
              await expect(areas.locator('.rail-modules [aria-current="page"]')).toHaveAttribute('href', '#' + route.split('/')[0])
            }
            if (route === 'agent') {
              await expect(page.locator('#main-content h1.sr-only')).toHaveText('Agent')
              await expect(page.locator('#main-content h1:not(.sr-only)')).toHaveCount(0)
              const composer = page.locator('#main-content').getByRole('form', {name:'Chat input'})
              await expect(composer.getByLabel('Message Agent')).toBeVisible()
              await expect(composer.getByRole('button', {name:/^Agent model,/})).toBeVisible()
              await expect(composer.getByRole('button', {name:'Send message'})).toBeDisabled()
            } else await expect(page.getByRole('heading', {name: title, level: 1, exact: true})).toBeVisible()
            if (route === 'org-chart') {
              await expect(page.getByRole('button', {name:'Fit to screen'})).toHaveCount(profile.admin ? 1 : 0)
              await expect(page.getByRole('combobox', {name:'Search workspace users'}))
                .toHaveCount(profile.admin && layout.name !== 'mobile' ? 1 : 0)
            }
            if (route === 'agent' || route === 'guide') {
              const crumb = page.locator('.breadcrumb')
              if (layout.name === 'mobile') await expect(crumb).toBeHidden()
              if (route === 'agent') {
                const draft = page.locator('.chat-new')
                const trigger = draft.locator('.chat-history-trigger')
                await expect(draft).toHaveText('New chat')
                await expect(trigger.locator('svg')).toBeVisible()
                const rect = await draft.boundingBox()
                if (layout.name === 'mobile') {
                  const workspace = (await page.locator('.mobile-toggle').boundingBox())!
                  expect(rect!.y).toBeGreaterThan(workspace.y + workspace.height)
                } else {
                  const view = (await page.locator('#main-content .agent-chat').boundingBox())!
                  const input = (await page.locator('#main-content .composer-card').boundingBox())!
                  const text = (await draft.locator('span').boundingBox())!
                  // The tab uses the same 16px inset and 1px frame as other view headers.
                  expect(text.x).toBeCloseTo(view.x + 17, 1)
                  expect(input.x + input.width / 2).toBeCloseTo(view.x + view.width / 2, 1)
                  expect(input.width).toBeLessThanOrEqual(view.width)
                }
                const spacing = await draft.evaluate(el => {
                  const box = el.getBoundingClientRect()
                  const title = el.querySelector('span')!.getBoundingClientRect()
                  const arrow = el.querySelector('svg')!.getBoundingClientRect()
                  const sidebar = document.querySelector<HTMLElement>('.nav-panel .nav-link[href="#agent"]')!
                  const inset = title.top - box.top
                  return {
                    horizontal: [title.left - box.left, arrow.left - title.right, box.right - arrow.right],
                    inset, height: box.height, sidebarHeight: sidebar.getBoundingClientRect().height,
                    bottom: box.bottom - title.bottom,
                  }
                })
                expect(spacing.horizontal).toEqual(Array(3).fill(2 * spacing.inset))
                expect(spacing.inset).toBe(8)
                expect(spacing.bottom).toBe(spacing.inset)
                expect(spacing.height).toBeCloseTo(spacing.sidebarHeight, 1)
                await draft.hover()
                await expect(draft.locator('.chat-close')).toHaveCount(0)
                expect(await draft.boundingBox()).toEqual(rect)
                await trigger.click()
                await expect(page.getByRole('menu', {name:'Chat history'})).toHaveText('No chat history')
                await page.keyboard.press('Escape')
                await expect(trigger).toBeFocused()
              } else if (layout.name !== 'mobile') {
                await expect(crumb).toHaveText(title)
                await expect(crumb.locator('svg')).toHaveCount(0)
              }
            }
            if (route === 'agent') {
              if (layout.name === 'mobile') await page.locator('.mobile-toggle').click()
              const tab = page.getByRole('link', {name: 'Agent', exact: true})
              await expect(tab).toHaveAttribute('aria-current', 'page')
              const selected = await colors(tab)
              expect(selected).toEqual({ink: agentInk, fill: 'rgba(0, 0, 0, 0)'})
              const dots = tab.locator('.agent-field')
              await expect(dots).toBeVisible()
              const rail = await colors(page.locator('.sidebar'))
              expect(contrast(agentInk, rail.fill)).toBeGreaterThanOrEqual(7)
              expect(contrast(agentInk, (await colors(dots)).ink)).toBeGreaterThanOrEqual(4.5)
              await expect(tab.locator('.agent-blob path')).toHaveCSS('fill', dotFill)
              await tab.hover()
              expect(await colors(tab)).toEqual(selected)
              await expect(tab.locator('.agent-blob path')).toHaveAttribute('d', /^M/)
              if (layout.name !== 'compact sidebar') {
                await expect(tab.locator('.agent-label > svg')).toHaveCSS('stroke', selected.ink)
              }
              if (layout.name === 'mobile') await page.locator('.menu-close').click()
            }
            for (const tag of await page.locator('.ui-status:visible').all()) {
              const {ink, fill} = await colors(tag)
              expect(contrast(ink, fill)).toBeGreaterThanOrEqual(theme === 'light' ? 7 : 4.5)
            }
            await fits(page)
            if (layout.name === 'mobile') await checkMobilePageAlignment(page)
            await checkControlCursors(page)
            await checkIconAlignment(page)
            const strip = page.locator('.view-strip')
            if (await strip.count()) {
              const scroller = page.locator(isMobile ? 'html' : '.primary-scroll')
              const edge = await page.locator('.view-bar').evaluate(el => ({
                filter: getComputedStyle(el, '::before').backdropFilter,
                mask: getComputedStyle(el, '::before').maskImage,
                fill: getComputedStyle(el, '::before').backgroundColor,
                secondLayer: getComputedStyle(el, '::after').content,
              }))
              expect(edge.filter).toBe('none')
              expect(edge.mask).toContain('rgb(0, 0, 0) 1px')
              expect(edge.fill).toBe((await colors(strip)).fill)
              expect(edge.secondLayer).toBe('none')
              const header = (await page.locator('.topbar').boundingBox())!
              const pills = (await strip.boundingBox())!
              expect(pills.y).toBeCloseTo(header.y + header.height)
              if (!isMobile) expect(await scroller.evaluate(el => parseFloat(getComputedStyle(el).scrollPaddingTop))).toBeGreaterThanOrEqual(pills.height)
              await scroller.evaluate(el => el.scrollTop = el.scrollHeight)
              expect(await strip.boundingBox()).toEqual(pills)
              if (isMobile) expect(await page.locator('.topbar').boundingBox()).toEqual(header)
              else expect((await scroller.boundingBox())!.y).toBeCloseTo(pills.y)
              const originalName = await strip.getByRole('button', {pressed: true}).locator(':scope > span').innerText()
              await strip.getByRole('button', {pressed: false}).first().click()
              expect(await scroller.evaluate(el => el.scrollTop)).toBe(0)
              expect(await strip.boundingBox()).toEqual(pills)
              expect(await page.locator('.topbar').boundingBox()).toEqual(header)
              await strip.getByRole('button', {name: new RegExp('^' + originalName)}).press('Space')
              await checkTopbarAlignment(page)
              await checkPillAlignment(strip)
              await checkNavigationColors(strip.getByRole('button', {pressed: true}),
                strip.getByRole('button', {pressed: false}).first(), (await colors(strip)).fill, theme, 'pill')
            }
            if (route === 'orders') {
              const order = page.locator('.buy-order-row').first()
              const orderRest = (await colors(order)).fill
              await order.hover()
              await expect(order).toHaveCSS('cursor', 'default')
              await expect(order.locator('strong').first()).toHaveCSS('cursor', 'default')
              await expect(order).toHaveCSS('background-color', isMobile ? orderRest : theme === 'light' ? 'rgb(240, 240, 242)' : 'rgb(39, 39, 42)')
            }
            if (route === 'catalog') {
              const metrics = await page.locator('.sourcing-metrics > div').evaluateAll(items => items.map(el => {
                const box = el.getBoundingClientRect()
                const label = el.querySelector('dt')!.getBoundingClientRect()
                const value = el.querySelector('dd')!.getBoundingClientRect()
                const style = getComputedStyle(el)
                const stacked = style.flexDirection === 'column'
                const left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft)
                return {
                  inset: Math.min(value.left, label.left) - left,
                  right: box.right - value.right,
                  offset: stacked ? Math.abs(label.left - value.left)
                    : Math.abs(value.top + value.bottom - label.top - label.bottom) / 2,
                  y: value.top,
                }
              }))
              expect(metrics).toHaveLength(3)
              for (const metric of metrics) {
                expect(metric.inset).toBeCloseTo(0)
                expect(metric.offset).toBeLessThanOrEqual(1)
                if (isMobile) expect(metric.right).toBeCloseTo(0)
                else expect(metric.y).toBeCloseTo(metrics[0].y)
              }
              if (isMobile) {
                expect(metrics[1].y).toBeGreaterThan(metrics[0].y)
                expect(metrics[2].y).toBeGreaterThan(metrics[1].y)
              }
              const card = page.locator('.buy-card').first()
              const compare = card.locator('.buy-compare')
              const heading = page.getByRole('heading', {name: 'Material sourcing', exact: true})
              await heading.hover()
              const resting = {ink:theme === 'light' ? 'rgb(82, 82, 87)' : 'rgb(172, 173, 176)', fill:'rgba(0, 0, 0, 0)'}
              await expect.poll(() => colors(compare)).toEqual(resting)
              const cardFill = (await colors(card)).fill
              const restingBorder = await card.evaluate(el => getComputedStyle(el).borderTopColor)
              expect(restingBorder).toBe(theme === 'light' ? lightLine : 'rgb(47, 48, 51)')
              // Moving over the photo should activate the card's link as well.
              await card.hover({position:{x:20,y:20}})
              const highlighted = {ink:theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)', fill:resting.fill}
              await expect.poll(() => colors(compare)).toEqual(highlighted)
              expect(contrast(resting.ink, cardFill)).toBeGreaterThanOrEqual(4.5)
              await expect(card).toHaveCSS('border-top-color', restingBorder)
              await expect(card).toHaveCSS('background-color', cardFill)
              const name = (await card.getByRole('heading').boundingBox())!
              const price = (await card.locator('.buy-card-price small').first().boundingBox())!
              const beforeHover = (await compare.locator('span').boundingBox())!
              expect(name.x).toBeCloseTo(price.x)
              const action = (await compare.boundingBox())!
              if (isMobile) expect(beforeHover.x + beforeHover.width / 2).toBeCloseTo(action.x + action.width / 2, 1)
              else expect(beforeHover.x).toBeCloseTo(name.x)
              const row = (await card.locator('.buy-card-price').boundingBox())!
              await compare.hover({position: {x: action.width - 4, y: action.height / 2}})
              const label = (await compare.locator('span').boundingBox())!
              const arrow = (await compare.locator('svg').boundingBox())!
              expect(label.x).toBeCloseTo(beforeHover.x)
              await expect(compare).toHaveCSS('padding', '4px 8px')
              expect(row.x - action.x).toBeCloseTo(8)
              expect(action.x + action.width - (row.x + row.width)).toBeCloseTo(8)
              expect(arrow.x - label.x - label.width).toBeCloseTo(8)
              expect(Math.abs((label.y + label.height / 2) - (arrow.y + arrow.height / 2))).toBeLessThanOrEqual(1)
              await expect.poll(() => colors(compare)).toEqual(highlighted)
              expect(contrast(highlighted.ink, cardFill)).toBeGreaterThanOrEqual(4.5)
              await heading.hover()
              await expect.poll(() => colors(compare)).toEqual(resting)
              await compare.focus()
              await expect.poll(() => colors(compare)).toEqual(highlighted)
              const destination = await compare.getAttribute('href')
              await compare.press('Enter')
              expect(new URL(page.url()).hash).toBe(destination)
              await page.goBack()
              const family = page.getByRole('navigation', {name: 'Material family'})
              await family.getByRole('button', {name: 'Aluminum', exact: true}).click()
              await expect(page.locator('.buy-card')).toHaveCount(1)
              await page.getByLabel('Search materials').fill('no such material')
              await checkMobileControlHeights(page)
              await checkIconFrames(page)
              await expect(page.locator('.buy-search button')).toHaveCount(0)
              await expect(page.getByRole('heading', {name: 'No matching materials'})).toBeVisible()
            }
            if (route === 'orders' || route === 'catalog') {
              await checkFieldFocus(page.locator('.buy-search input'), page.locator('.buy-search'))
            }
            if (route === 'orders') await checkDropdownOptions(page.getByLabel('Filter orders by status'), theme)
            if (route === 'catalog/al-plate') {
              await expect(page.getByRole('checkbox', {name:'Preferred only'})).toBeEnabled()
              await checkDropdownOptions(page.getByLabel('Sort by'), theme)
              await checkDropdownOptions(page.getByLabel('Lead time', {exact: true}), theme)
              const request = page.getByRole('button', {name: 'Request purchase'})
              if (profile.buying) {
                await expect(page.locator('.buy-quote button.supplier-star').first()).toBeVisible()
                await request.first().click()
                await checkDialog(page, 'Review purchase request', theme)
              } else {
                await expect(request).toHaveCount(0)
                await expect(page.locator('button.supplier-star')).toHaveCount(0)
                const badge = page.getByRole('img', {name:'Preferred supplier'}).first()
                await expect(badge).toBeVisible()
                await expect(badge).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
                await expect(badge.locator('svg')).toHaveCSS('fill', theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
              }
              await page.getByRole('spinbutton').fill('0')
              await expect(page.getByRole('alert')).toBeVisible()
              if (profile.buying) {
                await expect(request.first()).toBeDisabled()
                if (theme === 'light') {
                  await expect(request.first()).toHaveCSS('opacity', '1')
                  const {ink, fill} = await colors(request.first())
                  expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5)
                }
              }
            }
            if (route === 'orders/REQ-1041') {
              const tracking = page.locator('.buy-tracking')
              const {fill} = await colors(tracking)
              expect(fill).toBe(theme === 'light' ? 'rgb(234, 234, 236)' : 'rgb(43, 43, 47)')
              expect(contrast((await colors(tracking.locator('div').first())).ink, fill)).toBeGreaterThanOrEqual(4.5)
            }
            if (route === 'finance' && profile.finance) {
              await expect(page.locator('.mg-metric > div > svg')).toHaveCount(4)
              const ruby = theme === 'light' ? 'rgb(171, 18, 61)' : 'rgb(255, 128, 156)'
              for (const amount of await page.locator('.mg-metric:last-child .money, .mg-capital > div:nth-child(2) .money, .mg-lenders dl > div:first-child .money').all()) {
                await expect(amount).toHaveCSS('color', ruby)
              }
              if (layout.name === 'mobile') {
                const invoices = page.locator('.mg-scroll:visible').first()
                expect(await invoices.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
                await expect(invoices.getByText('Past due').first()).toBeVisible()
              }
              const review = page.locator('.mg-review-callout')
              const {fill} = await colors(review)
              const metricFill = (await colors(page.locator('.mg-metric').first())).fill
              expect(fill).not.toBe(metricFill)
              if (theme === 'light') expect(contrast(fill, metricFill)).toBeGreaterThanOrEqual(1.2)
              expect(fill).toBe(theme === 'light' ? 'rgb(229, 230, 232)' : 'rgb(38, 38, 41)')
              for (const part of ['strong', 'small', 'svg']) {
                const {ink} = await colors(review.locator(part))
                expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5)
              }
              const metrics = await page.locator('.mg-metric').evaluateAll(cards => cards.map(card => {
                const box = card.getBoundingClientRect()
                const icon = card.querySelector('svg')!.getBoundingClientRect()
                const label = card.querySelector('span')!
                const firstLineCenter = label.getBoundingClientRect().top + parseFloat(getComputedStyle(label).lineHeight) / 2
                return {top: icon.top - box.top, right: box.right - icon.right, offset: icon.top + icon.height / 2 - firstLineCenter}
              }))
              for (const metric of metrics) {
                expect(Math.abs(metric.offset)).toBeLessThanOrEqual(1)
                expect(metric.right).toBeCloseTo(metrics[0].top, 0)
                expect(metric.top).toBeCloseTo(metrics[0].top, 0)
              }
              await expect(page.locator('.mg-panel .mg-section-title svg')).toHaveCount(0)
              await expect(page.locator('.mg-page-title .ui-button')).toHaveCount(0)
              await expect(page.locator('.mg-panel .mg-add-trigger')).toHaveText('Request financing')
              const views = page.getByRole('navigation', {name: 'Financial views'})
              for (const [option, heading] of [['Invoices', 'Outstanding invoices'], ['Lenders', 'Lenders & debt'], ['Financing', 'Financing requests']]) {
                const button = views.getByRole('button', {name: option, exact: true})
                await button.click()
                await expect(button).toHaveAttribute('aria-pressed', 'true')
                await expect(page.getByRole('heading', {name: heading, exact: true})).toBeVisible()
                await expect(page.getByRole('heading', {name: 'Monthly revenue'})).toBeHidden()
                if (layout.name === 'mobile') await checkMobilePageAlignment(page)
                if (option !== 'Lenders') {
                  const bottom = page.locator('.mg-panel > :is(.mg-scroll, .mg-inline-empty, .mg-add-trigger):last-child:visible')
                  await expect(bottom).toHaveCSS('border-top-left-radius', '0px')
                  await expect(bottom).toHaveCSS('border-bottom-left-radius', '7px')
                  await expect(bottom).toHaveCSS('border-bottom-right-radius', '7px')
                }
              }
              await views.getByRole('button', {name: 'Overview'}).click()
              await page.getByRole('button', {name: 'Request financing'}).click()
              await checkDialog(page, 'Request financing', theme)
            }
            if (route === 'approvals' && profile.finance) {
              for (const decision of ['Approve', 'Decline']) {
                await page.getByRole('button', {name: decision, exact: true}).first().click()
                await checkDialog(page, decision + ' purchase request', theme)
              }
              await page.getByRole('button', {name: /Decision history/}).click()
            }
            await fits(page)
          })
        }
        expect(errors).toEqual([])
      })
    }
  }
}
