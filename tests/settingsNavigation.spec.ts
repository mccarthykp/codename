import { expect, test, type Locator, type Page } from '@playwright/test'
import { defaultModelSettings } from '../apps/web/src/core/agent'
import { createSeed } from '../apps/web/src/core/seed'
import { openSettings, openUserSwitcher, switchUser } from './settings'

const account = (page: Page) => page.getByRole('button', {name: /^Settings, currently /})
const settings = (page: Page) => page.getByRole('dialog', {name: 'Settings'})
const users = (page: Page) => page.getByRole('menu', {name: 'Switch user'})

for (const theme of ['light', 'dark'] as const) {
  const compact = theme === 'dark'
  test('Account keyboard and hover navigation, ' + theme, async ({page}) => {
    await page.emulateMedia({colorScheme:theme})
    await page.addInitScript(compact => {
      if (compact) {
        localStorage.setItem('codename.navigation.v1.ops.sidebar.compact','compact')
        localStorage.setItem('codename.density.v1.demo/ops','Compact')
      }
    },compact)
    await page.goto('./dashboard.html#catalog')
    const menu = page.getByRole('menu', {name:'Account'})
    const switcher = menu.getByRole('menuitem', {name:'Switch user'})
    const rows = users(page).getByRole('menuitemradio')
    await account(page).hover()
    await expect(menu.getByRole('menuitem')).toHaveText(['Switch user','Settings','Sign out'])
    await switcher.hover()
    await expect(users(page)).toBeInViewport({ratio:1})
    await expect(rows.locator('strong')).toHaveText(['Alex Morgan','Kevin McCarthy','Kyle McCarthy'])
    await expect(rows.locator('small')).toHaveText(['Operations','Workspace admin','Finance'])
    await expect(rows.first()).toBeChecked()
    await rows.last().hover()
    await expect(switcher).toHaveAttribute('aria-expanded','true')
    await page.mouse.move(720,360)
    await expect(menu).toHaveCount(0)

    await account(page).press('ArrowUp')
    await expect(menu.getByRole('menuitem',{name:'Sign out'})).toBeFocused()
    await page.keyboard.press('Home')
    await expect(switcher).toBeFocused()
    await expect(users(page)).toBeHidden()
    await page.keyboard.press('ArrowDown')
    await expect(menu.getByRole('menuitem',{name:'Settings'})).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(switcher).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(rows.first()).toBeFocused()
    await expect(rows.first()).toHaveCSS('outline-width','2px')
    await page.keyboard.press('ArrowUp')
    await expect(rows.last()).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(switcher).toBeFocused()
    await expect(users(page)).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(rows.first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(switcher).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(account(page)).toBeFocused()
    await expect(menu).toHaveCount(0)

    for (const name of ['Alex Morgan','Kyle McCarthy','Kevin McCarthy']) {
      if (name !== 'Alex Morgan') await switchUser(page, name)
      await openSettings(page)
      await expect(settings(page).locator('.nav-link[aria-current]')).toHaveText('General')
      await expect(settings(page).getByRole('button', {name:'Users', exact:true})).toHaveCount(name === 'Kevin McCarthy' ? 1 : 0)
      await expect(settings(page).getByText('Switch user')).toHaveCount(0)
      await settings(page).getByRole('button',{name:'Close settings'}).click()
      await expect(settings(page)).toHaveCount(0)
    }
  })

  test.describe('Mobile Settings in ' + theme, () => {
    test.use({hasTouch:true, colorScheme:theme, viewport:{width:compact ? 390 : 320, height:680}})
    test('the root has no selection and Back returns one level from each editor', async ({page}) => {
      const seed = createSeed()
      seed.workspaceModel = {...defaultModelSettings(), enabled:true}
      seed.accent = compact ? '#ffce20' : 'Teal'
      await page.addInitScript(seed => {
        sessionStorage.setItem('forgeworks.session.user.v1','admin')
        localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed))
      }, seed)
      await page.goto('./dashboard.html#catalog')
      await page.getByRole('button',{name:'Open navigation'}).tap()
      await account(page).tap()
      await page.getByRole('menuitem',{name:'Settings'}).tap()
      const dialog = settings(page)
      const button = (name: string) => dialog.getByRole('button',{name,exact:true})
      const nav = dialog.getByRole('navigation',{name:'Settings sections'})
      const search = nav.getByRole('searchbox')
      await expect(nav).toBeVisible()
      await expect(nav.locator('.active, [aria-current]')).toHaveCount(0)
      await expect(nav.getByText(/Switch user|Key bindings/)).toHaveCount(0)
      for (const term of ['density','keyboard shortcuts']) {
        await search.fill(term)
        await expect(nav.getByRole('status')).toHaveText('No settings found')
      }
      await search.clear()
      await button('Appearance').tap()
      await expect(button('Back to Settings')).toHaveAccessibleDescription('Settings › Appearance')
      await expect(dialog.getByLabel('Theme')).toBeVisible()
      await expect(dialog.getByText('Display density')).toHaveCount(0)
      await expect(button('Settings')).toHaveCount(0)
      await button('Back to Settings').tap()
      await expect(button('Appearance')).toBeFocused()
      for (const [tab, title] of [
        ['Skills','Add skill'], ['Users','Add user'], ['Roles','Add role'],
      ]) {
        await button(tab).tap()
        const add = tab === 'Skills' ? dialog.getByRole('region',{name:'Personal'}).getByRole('button',{name:title}) : button(title)
        await add.tap()
        const back = button('Back to ' + tab)
        await expect(back).toHaveAccessibleDescription([tab,title].join(' › '))
        const labels = back.locator('.icon-label > span > span')
        await expect(labels).toHaveText([tab,title])
        await expect(back.locator('.lucide-chevron-right')).toHaveCount(1)
        const muted = compact ? 'rgb(172, 173, 176)' : 'rgb(82, 82, 87)'
        await expect(labels.last()).toHaveCSS('color',compact ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
        expect(await back.locator('svg, .icon-label > span:not(:last-child) > span').evaluateAll(ancestors =>
          [...new Set(ancestors.map(node => getComputedStyle(node).color))])).toEqual([muted])
        await back.tap()
        await expect(add).toBeFocused()
        await button('Back to Settings').tap()
        await expect(button(tab)).toBeFocused()
        await expect(nav.locator('.active, [aria-current]')).toHaveCount(0)
      }
      await button('Back to workspace from Settings').tap()
      await expect(dialog).toHaveCount(0)
      await account(page).tap()
      await page.getByRole('menuitem',{name:'Switch user'}).tap()
      await users(page).getByRole('menuitemradio',{name:/Kyle McCarthy/}).tap()
      await openSettings(page)
      await expect(nav.getByRole('button',{name:'Users',exact:true})).toHaveCount(0)
    })
  })
}

test('desktop settings survive a switch to mobile and configured shortcuts open the mobile list', async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('codename.density.v1.demo/ops','Standard')
    localStorage.setItem('codename.bindings.v1.ops', JSON.stringify({preferences:'P'}))
  })
  await page.goto('./dashboard.html#catalog')
  await openSettings(page)
  const dialog = settings(page)
  await dialog.getByRole('button',{name:'Key bindings'}).click()
  await expect(dialog.getByText('Open settings',{exact:true})).toBeVisible()
  await page.setViewportSize({width:760,height:700})
  await expect(page.locator('html')).toHaveAttribute('data-density','compact')
  await expect(dialog.getByRole('navigation')).toBeVisible()
  await expect(dialog.getByText('Key bindings')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('codename.density.v1.demo/ops'))).toBe('Standard')
  await dialog.getByRole('button',{name:'Close settings'}).click()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('p')
  await expect(dialog.getByRole('navigation')).toBeVisible()
  await expect(dialog.locator('[aria-current]')).toHaveCount(0)
  await page.setViewportSize({width:1050,height:700})
  await expect(page.locator('html')).toHaveAttribute('data-density','standard')
  await expect(dialog.locator('.nav-link[aria-current]')).toHaveText('General')
  await dialog.getByRole('button',{name:'Appearance'}).click()
  await expect(dialog.getByLabel('Display density')).toHaveValue('Standard')
})

test('a long user menu scrolls inside a narrow viewport and excludes former members', async ({page}) => {
  const seed = createSeed()
  for (let i = 0; i < 25; i++) {
    const id = 'user-' + i
    seed.users.push({...seed.users[0],id,name:'Sample ' + i + ' ' + 'W'.repeat(20)})
    if (i) seed.grants[id] = []
  }
  await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed)),seed)
  await page.setViewportSize({width:320,height:640})
  await page.goto('./dashboard.html#catalog')
  await page.addStyleTag({content:'html {font-size:150%}'})
  const menu = await openUserSwitcher(page)
  await expect(menu.getByRole('menuitemradio')).toHaveCount(27)
  await expect(menu.getByText(/^Sample 0 /)).toHaveCount(0)
  const checkFit = async (popup: Locator) => {
    await expect(popup).toBeInViewport({ratio:.99})
    await expect.poll(() => popup.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  }
  await checkFit(menu)
  const parent = (await page.getByRole('menu',{name:'Account'}).boundingBox())!
  const child = (await menu.boundingBox())!
  expect(child.x + child.width).toBeCloseTo(parent.x + parent.width)
  await page.keyboard.press('End')
  await expect(menu.getByRole('menuitemradio').last()).toBeFocused()
  await expect.poll(() => menu.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
  await page.setViewportSize({width:320,height:360})
  await checkFit(menu)
  await page.keyboard.press('Home')
  await expect(menu.getByRole('menuitemradio').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem',{name:'Switch user'})).toBeFocused()
  await page.locator('.side-scrim').click({position:{x:305,y:200}})
  await expect(page.getByRole('menu',{name:'Account'})).toHaveCount(0)
})
