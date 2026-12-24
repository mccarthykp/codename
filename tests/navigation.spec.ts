import { expect, test, type Page } from '@playwright/test'
import { createSeed } from '../apps/web/src/core/seed'
import { observeMotion } from './motion'

const groupsKey = 'codename.navigation.v1.finance.sidebar.groups'
const headings = (page: Page) => page.getByRole('navigation', {name:'Primary navigation'}).getByRole('heading')

async function openSidebar(page: Page, profile = 'finance') {
  await page.addInitScript(id => sessionStorage.setItem('forgeworks.session.user.v1', id), profile)
  await page.goto('./dashboard.html#catalog')
  if (page.viewportSize()!.width <= 760) await page.getByRole('button', {name:'Open navigation'}).click()
  await expect(headings(page).first()).toBeVisible()
}

test('module order follows the profile across the drawer, rail, reload and access changes', async ({page, context}) => {
  await page.emulateMedia({colorScheme:'dark', reducedMotion:'reduce'})
  await openSidebar(page)
  const other = await context.newPage()
  await other.setViewportSize({width:390, height:844})
  await other.emulateMedia({reducedMotion:'reduce'})
  await openSidebar(other)
  // A partial preference from before a new group was added must include it exactly once.
  await other.evaluate(key => localStorage.setItem(key, JSON.stringify(['Procurement', 'Retired', 3, 'Procurement'])), groupsKey)
  await expect(headings(page).first()).toHaveText('Procurement')
  const initial = await headings(page).allTextContents()
  expect(initial[1]).toBe('Finance')
  expect(initial).toEqual(['Procurement', ...initial.slice(1).sort()])
  expect(initial).not.toContain('Retired')
  const finance = page.getByRole('button', {name:'Finance', exact:true})
  await expect(finance).toHaveAccessibleDescription(/drag to reorder modules.*Alt/)
  await page.getByRole('link', {name:'Purchase approvals', exact:true}).press('Alt+ArrowUp')
  await finance.press('Space')
  await finance.press('Alt+ArrowUp')
  const next = ['Finance', 'Procurement', ...initial.slice(2)]
  await expect(headings(page)).toHaveText(next)
  await expect(headings(other)).toHaveText(next)
  await expect(finance).toBeFocused()
  await expect(finance).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.nav-panel > [role=status]')).toHaveText('Finance moved to position 1 of ' + next.length)
  await finance.press('Alt+ArrowUp')
  await expect(headings(page)).toHaveText(next)
  await page.reload()
  await expect(headings(page)).toHaveText(next)
  await expect(finance).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('separator', {name:'Resize sidebar'}).press('Enter')
  const rail = page.locator('.rail-modules').getByRole('group')
  await expect(rail.nth(0)).toHaveAccessibleName('Shortcuts')
  await expect(rail.nth(1)).toHaveAccessibleName('Finance')
  await expect(rail.nth(1).getByRole('link').first()).toHaveAccessibleName('Purchase approvals')
  await other.getByRole('button', {name:'Finance', exact:true}).press('Alt+ArrowDown')
  await expect(rail.nth(1)).toHaveAccessibleName('Procurement')
  await expect(rail.nth(2)).toHaveAccessibleName('Finance')
  await expect(other.getByRole('button', {name:'Close navigation'})).toBeVisible()

  const limited = createSeed()
  limited.grants.finance = []
  await other.evaluate(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), limited)
  await expect(page.locator('.rail-group[aria-label="Finance"]')).toHaveCount(0)
  await other.evaluate(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), createSeed())
  await expect(rail.nth(2)).toHaveAccessibleName('Finance')
  const restricted = await context.newPage()
  await openSidebar(restricted, 'ops')
  await expect(restricted.locator('.nav-disclosure[aria-label="Finance"]')).toHaveCount(0)
  if (await headings(restricted).count() === 1) {
    await expect(headings(restricted).getByRole('button')).not.toHaveAttribute('aria-describedby')
  }
  expect(await restricted.evaluate(() => localStorage.getItem('codename.navigation.v1.ops.sidebar.groups'))).toBeNull()
})

test('a module drag moves its folded or expanded contents and cancels outside the modules or on a key', async ({page}) => {
  await page.emulateMedia({colorScheme:'light', reducedMotion:'no-preference'})
  await openSidebar(page, 'admin')
  const original = await headings(page).allTextContents()
  const procurement = page.getByRole('region', {name:'Procurement', exact:true})
  const current = procurement.locator('a[aria-current=page]')
  const finance = page.getByRole('region', {name:'Finance', exact:true})
  const header = finance.getByRole('button')
  await observeMotion(finance.locator('.nav-section-body'), 'gridTemplateRows')
  await header.click()
  await expect(finance.locator('.nav-section-body')).toHaveAttribute('data-motion-finished', 'gridTemplateRows')
  const from = (await procurement.boundingBox())!
  const to = (await finance.boundingBox())!
  const active = (await current.boundingBox())!
  const slot = page.locator('.nav-panel nav > .nav-drag-slot')
  const hold = async () => {
    await procurement.getByRole('button').hover()
    await page.mouse.down()
    await expect(procurement).toHaveAttribute('data-floating', 'moving')
    await page.mouse.move(720, to.y + to.height / 2)
    await expect.poll(() => slot.boundingBox()).toEqual({...from, y:to.y})
    await expect.poll(async () => (await current.boundingBox())!.y - (await procurement.boundingBox())!.y).toBeCloseTo(active.y - from.y)
  }
  await hold()
  await page.keyboard.press('Enter')
  await page.mouse.up()
  await expect(slot).toHaveCount(0)
  await expect(headings(page)).toHaveText(original)
  await expect(procurement.getByRole('button')).toHaveAttribute('aria-expanded', 'true')
  await hold()
  await page.mouse.move(720, to.y - 10)
  await page.mouse.up()
  await expect(slot).toHaveCount(0)
  await expect(headings(page)).toHaveText(original)
  await hold()
  await page.mouse.up()
  await expect(slot).toHaveCount(0)
  await expect(headings(page)).toHaveText(['Procurement', ...original.filter(name => name !== 'Procurement')])
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await expect(current).toBeVisible()
  expect((await procurement.boundingBox())!.y).toBeCloseTo(to.y)
  await expect(page).toHaveURL(/#catalog$/)
})

test('a touch hold moves a whole module and a swipe on its heading still scrolls', {tag:'@cdp'}, async ({browser, baseURL}) => {
  const context = await browser.newContext({baseURL, hasTouch:true, viewport:{width:390, height:844}, colorScheme:'dark', reducedMotion:'reduce'})
  try {
    const page = await context.newPage()
    await openSidebar(page, 'admin')
    const original = await headings(page).allTextContents()
    const finance = page.getByRole('button', {name:'Finance', exact:true})
    const procurement = page.getByRole('button', {name:'Procurement', exact:true})
    await finance.tap()
    await expect(finance).toHaveAttribute('aria-expanded', 'false')
    const touch = await context.newCDPSession(page)
    const start = (await finance.boundingBox())!, target = (await procurement.boundingBox())!
    await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:start.x + 24, y:start.y + 20}]})
    await expect(page.locator('.nav-group[data-floating=moving]')).toHaveAttribute('aria-label','Finance')
    await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:350,y:target.y + 20}]})
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
    const next = original.filter(name => name !== 'Finance')
    next.splice(next.indexOf('Procurement') + 1, 0, 'Finance')
    await expect(headings(page)).toHaveText(next)
    await expect(finance).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('button', {name:'Close navigation'})).toBeVisible()
    await finance.tap()
    await expect(finance).toHaveAttribute('aria-expanded', 'true')
    await page.setViewportSize({width:390,height:360})
    const first = headings(page).first().getByRole('button')
    const from = (await first.boundingBox())!
    const panel = page.locator('.nav-panel')
    const before = await panel.evaluate(node => node.scrollTop)
    await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:from.x + 24, y:from.y + 20}]})
    for (const dy of [10, 40, 80]) {
      await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:from.x + 24, y:from.y + 20 - dy}]})
    }
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
    await expect.poll(() => panel.evaluate(node => node.scrollTop)).toBeGreaterThan(before)
    await expect(first).toHaveAttribute('aria-expanded', 'true')
    await expect(headings(page)).toHaveText(next)
  } finally { await context.close() }
})
