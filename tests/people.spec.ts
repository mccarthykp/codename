import { expect, test, type Page } from '@playwright/test'
import { applyCommand, createSeed, STORAGE_KEY } from '../src/core'
import { demoUserKey } from '../src/demoSession'
import { openMemberPermissions, openRolePermissions, openSettings } from './settings'

const titles = ['Org chart', 'Onboarding', 'Hiring', 'Time tracking', 'Employees']

async function profile(page: Page, user: string, state = createSeed()) {
  await page.addInitScript(({key, userKey, user, state}) => {
    sessionStorage.setItem(userKey, user)
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state))
  }, {key: STORAGE_KEY, userKey: demoUserKey, user, state})
}

for (const mobile of [false, true]) {
  test.describe(mobile ? 'People on mobile' : 'People on desktop', () => {
    test.use({hasTouch: mobile, viewport: mobile ? {width: 320, height: 720} : {width: 1440, height: 920}})

    test('the five views follow sidebar order and use active workspace records', async ({page}, testInfo) => {
      const state = createSeed()
      state.users[0].email = 'alex@example.com'
      state.accent = mobile ? '#FFFF00' : 'Neutral'
      await profile(page, 'admin', state)
      await page.emulateMedia({colorScheme: mobile ? 'dark' : 'light'})
      await page.goto('./dashboard.html#org-chart')
      const main = page.getByRole('main')
      const chart = main.getByRole('list', {name:'Workspace roles'})
      await expect(chart.getByRole('heading')).toHaveText([/Finance/, /Operations/, /Workspace admin/])
      await expect(chart).toContainText('Alex Morgan')
      await expect(chart).not.toContainText('alex@example.com')
      await page.screenshot({path: testInfo.outputPath('org-chart.png')})
      const open = page.getByRole('button', {name:'Open navigation'})
      if (mobile) await open.tap()
      const group = page.getByRole('region', {name:'People', exact:true})
      await expect(group.getByRole('link')).toHaveText(titles)
      const toggle = group.getByRole('button', {name:'People', exact:true})
      await toggle.click()
      await expect(group.getByRole('link')).toHaveCount(0)
      await toggle.click()
      const empty = ['No onboarding plans yet.', 'No open positions or applications.', 'No clock activity recorded.']
      for (const [index, title] of titles.slice(1).entries()) {
        if (mobile && index) await open.tap()
        const link = group.getByRole('link', {name:title})
        if (mobile) await link.tap()
        else await link.click()
        await expect(main.getByRole('heading', {level:1})).toHaveText(title)
        if (empty[index]) await expect(main.getByRole('status')).toHaveText(empty[index])
      }
      const search = main.getByRole('searchbox', {name:'Search employees'})
      if (mobile) await search.tap()
      else {
        await main.focus()
        await page.keyboard.press('Tab')
        await expect(search).toBeFocused()
        await expect(search.locator('..')).toHaveCSS('outline-style', 'solid')
      }
      await search.fill('EXAMPLE.COM')
      await expect(main.getByRole('row')).toHaveCount(2)
      await expect(main.getByRole('table')).toContainText('Alex Morgan')
      await search.fill('unknown')
      await expect(main.getByRole('status')).toHaveText('No employees match this search.')
      await search.fill('')
      await expect(main.getByRole('row')).toHaveCount(4)
      await page.emulateMedia({colorScheme: mobile ? 'light' : 'dark'})
      await page.locator('html').evaluate(root => { root.style.fontSize = '200%' })
      expect(await main.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      if (!mobile) {
        await page.getByRole('separator', {name:'Resize sidebar'}).press('Enter')
        const rail = page.getByRole('group', {name:'People', exact:true})
        await expect(rail.getByRole('link')).toHaveCount(5)
        await expect(rail.getByRole('link', {name:'Employees'})).toHaveAttribute('aria-current', 'page')
        await rail.getByRole('link', {name:'Org chart'}).press('Enter')
        await expect(chart).toBeVisible()
      }
    })

    test('a temporary time grant cannot open other views and expires on the current page', async ({page}) => {
      const now = Date.now()
      await page.clock.install({time: now})
      const state = applyCommand(createSeed(), 'admin', {
        type:'delegate', userId:'finance', minutes:60, permissions:['people.time-tracking.read'],
      }, new Date(now).toISOString())
      state.users[0].clockedIn = false
      state.users[2].clockedIn = true
      await profile(page, 'finance', state)
      await page.goto('./dashboard.html#employees')
      const main = page.getByRole('main')
      await expect(main.getByRole('heading')).toHaveText('Access restricted')
      await page.goto('./dashboard.html#time-tracking')
      await expect(page.locator('.delegated-label')).toBeVisible()
      await expect(main.getByRole('row')).toHaveCount(3)
      await expect(main.getByRole('row', {name:/Alex Morgan/})).toContainText('Clocked out')
      await expect(main.getByRole('row', {name:/Kevin McCarthy/})).toContainText('Clocked in')
      await page.clock.fastForward(60 * 60_000)
      await expect(main.getByRole('heading')).toHaveText('Access restricted')
      await expect(main.getByRole('table')).toHaveCount(0)
      await expect(page.locator('a[href="#time-tracking"]')).toHaveCount(0)
    })
  })
}

test('People eligibility, user grants and revocation update another tab', async ({page, context}) => {
  await profile(page, 'admin')
  await page.goto('./dashboard.html#employees')
  const viewer = await context.newPage()
  await viewer.goto('./dashboard.html#employees')
  const heading = viewer.getByRole('main').getByRole('heading')
  await expect(heading).toHaveText('Access restricted')
  await expect(viewer.locator('a[href="#employees"]')).toHaveCount(0)

  await openSettings(page)
  const settings = page.getByRole('dialog', {name:'Settings'})
  const roles = settings.getByRole('button', {name:'Roles', exact:true})
  const people = settings.getByRole('group', {name:'People', exact:true})
  const employees = people.getByRole('switch', {name:'View employees'})
  const save = settings.getByRole('button', {name:'Save role'})
  await roles.click()
  await openRolePermissions(page, 'Operations')
  await expect(people.locator('strong')).toHaveText(titles.map(title => 'View ' + title.toLowerCase()))
  await employees.check()
  await save.click()
  await expect(save).toHaveCount(0)
  await expect(heading).toHaveText('Access restricted')
  await settings.getByRole('button', {name:'Users', exact:true}).click()
  await openMemberPermissions(page, 'Alex Morgan')
  await expect(people.getByRole('switch')).toHaveCount(1)
  await employees.check()
  await settings.getByRole('button', {name:'Save permissions'}).click()
  await expect(heading).toHaveText('Employees')
  await expect(viewer.getByRole('region', {name:'People'}).getByRole('link')).toHaveText(['Employees'])
  await roles.click()
  await openRolePermissions(page, 'Operations')
  await employees.uncheck()
  await save.click()
  await expect(heading).toHaveText('Access restricted')
  await expect(viewer.locator('a[href="#employees"]')).toHaveCount(0)
})
