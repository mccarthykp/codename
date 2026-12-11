import { observeMotion } from './motion'
import { expect, test, type Locator, type Page } from '@playwright/test'

const profiles = [
  { name: 'Alex Morgan', finance: false, admin: false, buying: true },
  { name: 'Kyle McCarthy', finance: true, admin: false, buying: false },
  { name: 'Kevin McCarthy', finance: true, admin: true, buying: true },
]
const layouts = [
  { name: 'desktop', width: 1440, height: 920 },
  { name: 'compact sidebar', width: 900, height: 900 },
  { name: 'mobile', width: 320, height: 740 },
]

function luminance(rgb: string) {
  const [r, g, b] = rgb.match(/[\d.]+/g)!.slice(0, 3).map(channel => {
    const value = Number(channel) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(first: string, second: string) {
  const a = luminance(first), b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

async function colors(element: Locator) {
  return element.evaluate(node => {
    const {color, backgroundColor} = getComputedStyle(node)
    return {ink: color, fill: backgroundColor}
  })
}

async function checkNavigationColors(selected: Locator, other: Locator, surrounding: string, light: boolean) {
  await other.hover()
  const hover = await colors(other)
  const active = await colors(selected)
  expect(active.ink).toBe('rgb(255, 255, 255)')
  for (const child of await selected.locator('span, svg, b').all()) {
    await expect(child).toHaveCSS('color', active.ink)
  }
  expect(contrast(hover.ink, hover.fill)).toBeGreaterThanOrEqual(4.5)
  expect(contrast(active.ink, active.fill)).toBeGreaterThanOrEqual(4.5)
  if (light) {
    // Hover is a subtle surface change. Selection and foregrounds carry stronger contrast.
    const hoverContrast = contrast(hover.fill, surrounding)
    expect(hoverContrast).toBeGreaterThanOrEqual(1.15)
    expect(hoverContrast).toBeLessThan(2)
    expect(contrast(active.fill, surrounding)).toBeGreaterThanOrEqual(3)
    expect(contrast(active.fill, hover.fill)).toBeGreaterThanOrEqual(3)
  }
  await selected.hover()
  expect(await colors(selected)).toEqual(active)
}

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme} tab and toolbar hovers match with a system or saved theme`, async ({page}) => {
    const opposite = scheme === 'dark' ? 'light' : 'dark'
    await page.emulateMedia({colorScheme: scheme})
    await page.goto('./')

    async function checkHover() {
      const tab = page.getByRole('button', {name: 'Carbon steel', exact: true})
      const theme = page.getByRole('button', {name: `Switch to ${opposite} mode`})
      await tab.hover()
      const hovered = await colors(tab)
      await theme.hover()
      expect(await colors(theme)).toEqual(hovered)
      await expect(theme.locator('svg')).toHaveCSS('stroke', hovered.ink)
      expect(contrast(hovered.ink, hovered.fill)).toBeGreaterThanOrEqual(4.5)
      const pane = (await colors(page.locator('.work-body'))).fill
      expect(luminance(hovered.fill) > luminance(pane)).toBe(scheme === 'dark')
      await theme.press('Tab')
      const bell = page.getByRole('button', {name: /^Notifications,/})
      await expect(bell).toBeFocused()
      await expect(bell).toHaveCSS('outline-style', 'solid')
      const focus = await bell.evaluate(el => getComputedStyle(el).outlineColor)
      expect(contrast(focus, pane)).toBeGreaterThanOrEqual(3)
    }

    await checkHover()
    await page.emulateMedia({colorScheme: opposite})
    await page.getByRole('button', {name: `Switch to ${scheme} mode`}).click()
    await page.reload()
    await checkHover()

    const toggle = page.getByRole('button', {name: 'Toggle sidebar size'})
    await toggle.click()
    await page.getByRole('heading', {name: 'Material sourcing'}).hover()
    const selected = await colors(toggle)
    await toggle.hover()
    expect(await colors(toggle)).toEqual(selected)
    expect(selected).toEqual(await colors(page.getByRole('button', {name: 'All materials', exact: true})))
    expect(selected.ink).toBe('rgb(255, 255, 255)')
    await expect(toggle.locator('svg')).toHaveCSS('stroke', selected.ink)
  })
}

async function checkTopbarAlignment(page: Page) {
  const content = (await page.locator('.view-strip').boundingBox())!
  const buttons = page.locator('.topbar').getByRole('button')
  const first = (await buttons.first().boundingBox())!
  const last = (await buttons.last().boundingBox())!
  expect(Math.abs(first.x - content.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(last.x + last.width - content.x - content.width)).toBeLessThanOrEqual(1)
}

for (const theme of ['light', 'dark'] as const) {
  test(`finance actions, status labels, and mobile chart values have readable contrast in ${theme} mode`, async ({page}) => {
    await page.emulateMedia({colorScheme: theme === 'dark' ? 'light' : 'dark'})
    await page.goto('./')
    await page.getByRole('button', {name: `Switch to ${theme} mode`}).click()
    await page.getByRole('button', {name: /^Switch demo user, currently/}).click()
    await page.getByRole('dialog').getByRole('button', {name: /Kyle McCarthy/}).click()
    await page.setViewportSize({width: 390, height: 844})
    for (const bar of await page.locator('.mg-bar').all()) {
      const label = await colors(bar.locator('span'))
      expect(contrast(label.ink, (await colors(bar)).fill)).toBeGreaterThanOrEqual(4.5)
    }
    const overdue = await colors(page.getByText('Past due', {exact: true}).first())
    expect(contrast(overdue.ink, overdue.fill)).toBeGreaterThanOrEqual(4.5)

    await page.getByRole('button', {name: 'Review requests'}).click()
    const approve = await colors(page.getByRole('button', {name: 'Approve', exact: true}).first())
    expect(contrast(approve.ink, approve.fill)).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('button', {name: 'Decline', exact: true}).first().click()
    await page.getByLabel('Reason for decline').fill('Review the requested quantity.')
    const confirm = page.getByRole('button', {name: 'Confirm decline'})
    const resting = await colors(confirm)
    await confirm.hover()
    const hovered = await colors(confirm)
    expect(hovered.fill).not.toBe(resting.fill)
    for (const {ink, fill} of [resting, hovered]) expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5)
  })
}

test('top bar follows the centered content column on wide screens', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.setViewportSize({width: 2160, height: 1080})
  await page.goto('./')
  await checkTopbarAlignment(page)
  await page.getByRole('button', {name: 'Toggle sidebar size'}).click()
  await checkTopbarAlignment(page)
})

test('sections, the desktop sidebar, and the mobile drawer animate in both directions', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.goto('./')
  async function checkTransition(element: Locator, property: string, toggle: Locator) {
    await observeMotion(element, property)
    await toggle.press('Enter')
    await expect(element).toHaveAttribute('data-motion-finished', property)
  }

  const group = page.getByRole('region', {name: 'Procurement'})
  const disclosure = group.getByRole('button')
  const body = group.locator('.nav-section-body')
  const sidebar = page.locator('.sidebar')
  const desktopToggle = page.getByRole('button', {name: 'Toggle sidebar size'})
  await checkTransition(body, 'gridTemplateRows', disclosure)
  expect((await body.boundingBox())!.height).toBe(0)
  await checkTransition(body, 'gridTemplateRows', disclosure)
  await checkTransition(sidebar, 'width', desktopToggle)
  await checkTransition(sidebar, 'width', desktopToggle)
  await page.setViewportSize({width: 390, height: 844})
  await expect(sidebar).toBeHidden()
  await checkTransition(sidebar, 'transform', page.getByRole('button', {name: 'Open navigation'}))
  await checkTransition(sidebar, 'transform', page.getByRole('button', {name: 'Close navigation'}))

  await page.emulateMedia({reducedMotion: 'reduce'})
  async function checkImmediate(toggle: Locator) {
    const active = await toggle.evaluate(async button => {
      if (!(button instanceof HTMLButtonElement)) throw new Error('Expected navigation button')
      button.click()
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      return document.getAnimations().filter(animation => animation.playState === 'running').length
    })
    expect(active).toBe(0)
  }
  await checkImmediate(page.getByRole('button', {name: 'Open navigation'}))
  await checkImmediate(page.getByRole('button', {name: 'Close navigation'}))
  await page.setViewportSize({width: 1440, height: 920})
  await checkImmediate(disclosure)
  expect((await body.boundingBox())!.height).toBe(0)
  await checkImmediate(desktopToggle)
  await expect(page.locator('.nav-panel')).toBeHidden()
})

test('a repeat click reverses navigation from its current position', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.goto('./')
  // Slow only this test so the second physical click reliably lands mid-transition.
  await page.addStyleTag({content: '.workspace { --nav-duration-ms:650; }'})

  async function reverse(toggle: Locator, moving: Locator, dimension: 'height' | 'width' | 'x', end: number) {
    const button = (await toggle.boundingBox())!
    const x = button.x + button.width / 2, y = button.y + button.height / 2
    const read = async () => (await moving.boundingBox())![dimension]
    const start = await read()
    const progress = async () => ((await read()) - start) / (end - start)
    await page.mouse.click(x, y)
    await expect.poll(progress, {intervals: [16]}).toBeGreaterThan(0.35)
    const before = await progress()
    expect(before).toBeLessThan(0.85)
    await page.mouse.click(x, y)
    const after = await progress()
    expect(Math.abs(after - before)).toBeLessThan(0.15)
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
  const compactWidth = (await rail.boundingBox())!.width - 1
  const fullWidth = (await sidebar.boundingBox())!.width
  const desktopToggle = page.getByRole('button', {name: 'Toggle sidebar size'})
  await reverse(desktopToggle, sidebar, 'width', compactWidth)
  await desktopToggle.click()
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(compactWidth)
  await reverse(desktopToggle, sidebar, 'width', fullWidth)
  await expect(desktopToggle).toHaveAttribute('aria-expanded', 'false')

  await page.setViewportSize({width: 390, height: 844})
  const open = page.getByRole('button', {name: 'Open navigation'})
  await open.click()
  const close = page.getByRole('button', {name: 'Close navigation'})
  const openX = await sidebar.evaluate(el => parseFloat(getComputedStyle(el).left))
  await expect.poll(async () => (await sidebar.boundingBox())!.x).toBeCloseTo(openX)
  const width = (await sidebar.boundingBox())!.width
  await reverse(close, sidebar, 'x', openX - width * 1.1)
  await expect(open).toHaveAttribute('aria-expanded', 'true')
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
    await page.goto('./')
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

    const desktop = page.getByRole('button', {name: 'Toggle sidebar size'})
    await burst(desktop, desktop, 5)
    await expect(page.locator('.nav-panel')).toBeHidden()
    await burst(desktop, desktop, 7)
    await expect(disclosure).toBeVisible()

    await page.setViewportSize({width: 390, height: 844})
    const mobile = page.getByRole('button', {name: 'Open navigation'})
    await expect(page.locator('.sidebar')).toBeHidden()
    await burst(mobile, mobile, 5)
    const close = page.getByRole('button', {name: 'Close navigation'})
    await expect(close).toBeInViewport()
    await burst(close, mobile, 5)
    await expect(page.locator('.sidebar')).toBeHidden()
  })
}

async function checkPillAlignment(strip: Locator) {
  const header = strip.page().locator('main header').first()
  const contentLeft = (await header.boundingBox())!.x
  const rowStarts = await strip.getByRole('button').evaluateAll(buttons => {
    const rows = new Map<number, number>()
    for (const button of buttons) {
      const {top, left} = button.getBoundingClientRect()
      if (!rows.has(top)) rows.set(top, left)
    }
    return [...rows.values()]
  })
  for (const left of rowStarts) expect(Math.abs(left - contentLeft)).toBeLessThanOrEqual(1)
  const offsets = await strip.getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const pill = button.getBoundingClientRect()
    const parts = Array.from(button.children, child => child.getBoundingClientRect())
    const horizontal = Math.abs((parts[0].left - pill.left) - (pill.right - parts[parts.length - 1].right)) / 2
    const vertical = Math.max(...parts.map(part => Math.abs((part.top + part.bottom) - (pill.top + pill.bottom)) / 2))
    return {label: button.textContent, horizontal, vertical}
  }))
  expect(offsets.filter(({horizontal, vertical}) => horizontal > 1 || vertical > 1)).toEqual([])
}

async function checkIconFrames(page: Page) {
  const frames = page.locator(':is(.area-rail a, .rail-profile, .rail-brand, .icon-button, .mobile-close, .buy-search button, .buy-star, .buy-icon-button, .mg-icon-btn, .notice-icon, .mg-icon, .mg-avatar, .avatar, .supplier-mark, .buy-timeline-mark):visible')
  const mismatches = await frames.evaluateAll(elements => elements.filter(el => {
    const style = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const size = parseFloat(style.getPropertyValue('--control-height'))
    const glyph = parseFloat(style.getPropertyValue('--icon-size'))
    const inset = (size - glyph) / 2
    const child = el.querySelector(':scope > :is(svg, img, span)')?.getBoundingClientRect()
    return Math.abs(box.width - size) > 0.5 || Math.abs(box.height - size) > 0.5 ||
      style.borderRadius !== style.getPropertyValue('--nav-radius').trim() ||
      [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].some(p => parseFloat(p) !== inset) ||
      (child && (Math.abs(child.left - box.left - (size - child.width) / 2) > 1 ||
        Math.abs(child.top - box.top - (size - child.height) / 2) > 1))
  }).map(el => el.outerHTML.slice(0, 160)))
  expect(mismatches).toEqual([])
}

async function checkIconAlignment(page: Page) {
  await checkIconFrames(page)
  const offsets = await page.locator(
    '.icon-label:visible, .breadcrumb strong > span:visible, .buy-search input:visible, ' +
    '.mg-review-callout > span:visible, .notice-icon + div:visible, .mg-lender-title > div:visible'
  ).evaluateAll(labels => labels.map(label => {
    const preceding = label.previousElementSibling
    const icon = preceding?.matches('svg') ? preceding : preceding?.querySelector('svg')
    if (!icon) throw new Error('Missing leading icon for ' + label.textContent)
    const a = icon.getBoundingClientRect(), b = label.getBoundingClientRect()
    return {text: label.textContent, offset: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2))}
  }))
  expect(offsets.filter(pair => pair.offset > 1)).toEqual([])
}

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
}

async function checkDialog(page: Page, title: string) {
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await checkIconFrames(page)
  const bounds = await dialog.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
}

for (const profile of profiles) {
  for (const theme of ['light', 'dark'] as const) {
    for (const layout of layouts) {
      test(`${profile.name} / ${theme} / ${layout.name}`, async ({page}) => {
        const errors: string[] = []
        page.on('pageerror', error => errors.push(error.message))
        await page.setViewportSize({width: layout.width, height: layout.height})
        await page.emulateMedia({colorScheme: theme})
        await page.goto('./')
        await expect(page.getByRole('button', {name: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'})).toBeVisible()
        const logo = page.locator('.company-logo:visible')
        await expect(logo).toHaveCount(1)
        await expect(logo).toBeInViewport()
        await expect(page.locator('.top-actions')).toHaveText('')
        if (layout.name === 'mobile') {
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
          await expect(logo).toBeInViewport()
          await page.getByRole('button', {name: 'Open navigation'}).click()
        }
        const workspaceName = page.getByText('Demo Workspace', {exact: true})
        await expect(workspaceName).toBeVisible()
        const nameBox = (await workspaceName.boundingBox())!
        const logoBox = (await logo.boundingBox())!
        expect(Math.abs((nameBox.y + nameBox.height / 2) - (logoBox.y + logoBox.height / 2))).toBeLessThanOrEqual(1)
        await page.getByRole('button', {name: /^Switch demo user, currently/}).click()
        await page.getByRole('dialog').getByRole('button', {name: new RegExp(profile.name)}).click()
        const areas = page.getByRole('navigation', {name: 'Workspace areas'})
        if (layout.name === 'mobile') await page.getByRole('button', {name: 'Open navigation'}).click()
        const moduleNames = profile.finance ? ['Finance', 'Procurement', 'Workspace'] : ['Procurement', 'Workspace']
        const headings = page.getByRole('navigation', {name: 'Primary navigation'}).getByRole('heading')
        const areaLinks = areas.getByRole('link', {name: /^Open .* area$/})
        await expect(headings).toHaveText(moduleNames)
        await expect(areaLinks).toHaveCount(moduleNames.length)
        for (const [index, name] of moduleNames.entries()) {
          await expect(areaLinks.nth(index)).toHaveAccessibleName('Open ' + name + ' area')
        }
        const firstIcon = (await areaLinks.first().locator('svg').boundingBox())!
        const firstLabel = (await headings.first().locator('span').boundingBox())!
        expect(Math.abs(firstIcon.y + firstIcon.height / 2 - firstLabel.y - firstLabel.height / 2)).toBeLessThanOrEqual(1)
        if (layout.name !== 'mobile') {
          const railBounds = await areas.boundingBox()
          const icon = areas.locator('a svg').first()
          const iconBounds = await icon.boundingBox()
          const toggle = page.getByRole('button', {name: 'Toggle sidebar size'})
          await toggle.click()
          await expect(toggle).toHaveAttribute('aria-expanded', 'false')
          await expect(page.locator('.nav-panel')).toBeHidden()
          expect(await areas.evaluate(el => getComputedStyle(el, '::after').display)).toBe('none')
          await expect(areas).toBeVisible()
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
            await toggle.click()
            await expect(toggle).toHaveAttribute('aria-expanded', 'true')
            await expect(page.locator('.nav-panel')).toBeVisible()
            expect(await areas.boundingBox()).toEqual(railBounds)
            expect(await icon.boundingBox()).toEqual(iconBounds)
          }
        }

        await expect(logo).toHaveCount(1)
        await expect(areas.locator('.company-logo')).toBeInViewport()
        await checkIconAlignment(page)
        const rail = await colors(page.locator('.sidebar'))
        const panel = await colors(page.locator('.work-body'))
        expect(luminance(rail.fill)).toBeLessThan(luminance(panel.fill))
        if (theme === 'light') expect(luminance(panel.fill)).toBeLessThan(1)
        if (layout.name === 'compact sidebar') {
          await checkNavigationColors(areas.locator('.current-area'),
            areas.locator('a:not(.current-area)').first(), rail.fill, theme === 'light')
        } else {
          const navigation = page.getByRole('navigation', {name: 'Primary navigation'})
          await checkNavigationColors(navigation.locator('[aria-current="page"]'),
            navigation.locator('a:not([aria-current])').first(), rail.fill, theme === 'light')
          const groups = navigation.getByRole('region')
          for (const group of await groups.all()) {
            const toggle = group.getByRole('button')
            const firstLink = group.getByRole('link').first()
            await expect(firstLink).toBeVisible()
            await firstLink.hover()
            const resting = await colors(toggle)
            await toggle.hover()
            const hovered = await colors(toggle)
            expect(hovered.ink).not.toBe(resting.ink)
            expect(hovered.fill).toBe('rgba(0, 0, 0, 0)')
            expect(contrast(hovered.ink, rail.fill)).toBeGreaterThanOrEqual(4.5)
            await expect(toggle.locator('span')).toHaveCSS('color', hovered.ink)
            await expect(toggle.locator('svg')).toHaveCSS('stroke', hovered.ink)
            await toggle.click()
            await expect(toggle).toHaveAttribute('aria-expanded', 'false')
            await expect(group.getByRole('link')).toHaveCount(0)
            await toggle.hover()
            expect(await colors(toggle)).toEqual(hovered)
            await toggle.press('Space')
            await expect(toggle).toHaveAttribute('aria-expanded', 'true')
            await expect(firstLink).toBeVisible()
          }
          const railBounds = (await areas.boundingBox())!
          expect(await areas.evaluate(el => getComputedStyle(el, '::after').display)).not.toBe('none')
          const dividerWidth = await areas.evaluate(el => parseFloat(getComputedStyle(el, '::after').width))
          const dividerRight = railBounds.x + railBounds.width
          const icon = (await areas.locator('a svg').first().boundingBox())!
          const iconGap = dividerRight - dividerWidth - (icon.x + icon.width)
          for (const label of ['.workspace-name', '.nav-disclosure span']) {
            const bounds = (await page.locator(label).first().boundingBox())!
            expect(bounds.x - dividerRight).toBeCloseTo(iconGap, 0)
          }
        }
        const guide = areas.getByRole('link', {name: 'Demo guide'})
        const profileButton = areas.getByRole('button', {name: 'Switch demo user, currently ' + profile.name})
        const guideBounds = (await guide.boundingBox())!
        const profileBounds = (await profileButton.boundingBox())!
        const railBounds = (await areas.boundingBox())!
        expect(guideBounds.y + guideBounds.height).toBeLessThanOrEqual(profileBounds.y)
        expect(railBounds.y + railBounds.height - profileBounds.y - profileBounds.height).toBeLessThanOrEqual(20)
        await profileButton.press('Enter')
        await expect(page.getByRole('dialog', {name: 'Switch demo user'})).toBeVisible()
        await page.keyboard.press('Escape')
        await guide.press('Enter')
        await expect(page.getByRole('heading', {name: 'Demo guide', level: 1})).toBeVisible()
        if (layout.name === 'mobile') await page.getByRole('button', {name: 'Open navigation'}).click()
        await expect(guide).toHaveAttribute('aria-current', 'page')
        await expect(areas.getByRole('link', {name: 'Open Finance area'})).toHaveCount(profile.finance ? 1 : 0)
        await areas.getByRole('link', {name: 'Open Procurement area'}).click()
        const routes: [string, string][] = [
          ['catalog', 'Material sourcing'], ['catalog/al-plate', 'Aluminum plate'],
          ['orders', 'Purchase orders'], ['orders/REQ-1043', 'Purchase request REQ-1043'],
          ['orders/REQ-1041', 'Purchase order PO-1041'], ['suppliers', 'Supplier directory'],
          ['inbox', 'Notifications'], ['guide', 'Demo guide'],
          ['finance', profile.finance ? 'Finance overview' : 'Access restricted'],
          ['approvals', profile.finance ? 'Purchase approvals' : 'Access restricted'],
          ['admin', profile.admin ? 'User permissions' : 'Access restricted'],
        ]
        for (const [route, title] of routes) {
          await test.step(route, async () => {
            await page.goto('./#' + route)
            await expect(page.getByRole('heading', {name: title, level: 1, exact: true})).toBeVisible()
            await fits(page)
            await checkIconAlignment(page)
            const strip = page.locator('.view-strip')
            if (await strip.count()) {
              await checkTopbarAlignment(page)
              await checkPillAlignment(strip)
              await checkNavigationColors(strip.getByRole('button', {pressed: true}),
                strip.getByRole('button', {pressed: false}).first(), (await colors(strip)).fill, theme === 'light')
            }
            if (route === 'catalog') {
              const card = page.locator('.buy-card').first()
              const compare = card.locator('.buy-compare')
              await page.getByRole('heading', {name: 'Material sourcing', exact: true}).hover()
              const resting = await colors(compare)
              const restingBorder = await card.evaluate(el => getComputedStyle(el).borderTopColor)
              await card.locator('.buy-photo').hover()
              const highlighted = await colors(compare)
              expect(highlighted.fill).not.toBe(resting.fill)
              expect(await card.evaluate(el => getComputedStyle(el).borderTopColor)).not.toBe(restingBorder)
              const name = (await card.getByRole('heading').boundingBox())!
              const price = (await card.locator('.buy-card-price small').first().boundingBox())!
              const beforeHover = (await compare.locator('span').boundingBox())!
              expect(beforeHover.x).toBeCloseTo(name.x)
              expect(beforeHover.x).toBeCloseTo(price.x)
              const action = (await compare.boundingBox())!
              const row = (await card.locator('.buy-card-price').boundingBox())!
              await compare.hover({position: {x: action.width - 4, y: action.height / 2}})
              const label = (await compare.locator('span').boundingBox())!
              const arrow = (await compare.locator('svg').boundingBox())!
              expect(label.x).toBeCloseTo(beforeHover.x)
              expect(label.x - action.x).toBeCloseTo(8)
              expect(action.x + action.width - (row.x + row.width)).toBeCloseTo(8)
              expect(arrow.x - label.x - label.width).toBeCloseTo(8)
              expect(Math.abs((label.y + label.height / 2) - (arrow.y + arrow.height / 2))).toBeLessThanOrEqual(1)
              const hover = await colors(compare)
              expect(hover).toEqual(highlighted)
              expect(contrast(hover.ink, hover.fill)).toBeGreaterThanOrEqual(4.5)
              const destination = await card.getAttribute('href')
              await card.press('Enter')
              expect(new URL(page.url()).hash).toBe(destination)
              await page.goBack()
              const family = page.getByRole('navigation', {name: 'Material family'})
              await family.getByRole('button', {name: 'Aluminum', exact: true}).click()
              await expect(page.locator('.buy-card')).toHaveCount(1)
              await page.getByLabel('Search materials').fill('no such material')
              await expect(page.getByRole('heading', {name: 'No matching materials'})).toBeVisible()
            }
            if (route === 'catalog/al-plate') {
              const request = page.getByRole('button', {name: 'Request purchase'})
              if (profile.buying) {
                await request.first().click()
                await checkDialog(page, 'Review purchase request')
              } else await expect(request).toHaveCount(0)
              await page.getByRole('spinbutton').fill('0')
              await expect(page.getByRole('alert')).toBeVisible()
              if (profile.buying) await expect(request.first()).toBeDisabled()
            }
            if (route === 'finance' && profile.finance) {
              await expect(page.locator('.mg-metric > div > svg')).toHaveCount(4)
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
              const views = page.getByRole('navigation', {name: 'Financial views'})
              for (const [option, heading] of [['Invoices', 'Outstanding invoices'], ['Lenders', 'Lenders & debt'], ['Financing', 'Financing requests']]) {
                const button = views.getByRole('button', {name: option, exact: true})
                await button.click()
                await expect(button).toHaveAttribute('aria-pressed', 'true')
                await expect(page.getByRole('heading', {name: heading, exact: true})).toBeVisible()
                await expect(page.getByRole('heading', {name: 'Monthly revenue'})).toBeHidden()
              }
              await views.getByRole('button', {name: 'Overview'}).click()
              await page.getByRole('button', {name: 'Request financing'}).click()
              await checkDialog(page, 'Request financing')
            }
            if (route === 'approvals' && profile.finance) {
              for (const decision of ['Approve', 'Decline']) {
                await page.getByRole('button', {name: decision, exact: true}).first().click()
                await checkDialog(page, decision + ' purchase request')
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
