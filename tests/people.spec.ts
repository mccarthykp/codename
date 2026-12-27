import { expect, test, type Page } from '@playwright/test'
import { applyCommand, createSeed, STORAGE_KEY } from '../apps/web/src/core'
import { demoUserKey } from '../apps/web/src/demoSession'
import { openMemberPermissions, openRolePermissions, openSettings } from './settings'

const titles = ['Org chart', 'Onboarding', 'Hiring', 'Time tracking', 'Employees']
const chartMembers = [
  {userId:'admin', x:0, y:-200},
  {userId:'ops', x:-340, y:200, parentId:'admin'},
  {userId:'finance', x:340, y:200, parentId:'admin'},
]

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
      const chart = main.locator('.org-chart')
      await expect(chart.getByRole('heading', {level:1})).toHaveText('Org chart')
      await expect(chart.getByRole('button', {name:'Fit to screen'})).toBeDisabled()
      await expect(chart.locator('.org-node')).toHaveCount(0)
      if (!mobile) await expect(chart.locator('.org-empty')).toContainText('Search for a workspace user to add them.')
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

    test('viewers can pan and fit the entire chart without changing its layout', async ({page}, testInfo) => {
      const state = mobile ? createSeed() : applyCommand(createSeed(), 'admin', {
        type:'delegate', userId:'finance', minutes:60, permissions:['people.org-chart.read', 'people.employees.read'],
      })
      state.users[0].email = 'alex@example.com'
      state.orgChart = chartMembers
      await profile(page, mobile ? 'admin' : 'finance', state)
      await page.emulateMedia({colorScheme:mobile ? 'light' : 'dark', reducedMotion:'reduce'})
      await page.goto('./dashboard.html#org-chart')
      const chart = page.locator('.org-chart')
      const nodes = chart.locator('.org-node')
      const fit = chart.getByRole('button', {name:'Fit to screen'})
      await expect(nodes).toHaveCount(3)
      await expect(chart.getByRole('combobox', {name:'Search workspace users'})).toHaveCount(0)
      await expect(chart).toContainText('Alex Morgan')
      await expect(chart).not.toContainText('alex@example.com')
      const find = chart.getByRole('combobox', {name:'Find on chart'})
      if (mobile) {
        const bounds = (await chart.boundingBox())!
        const field = (await find.boundingBox())!
        expect(field.x - bounds.x).toBeCloseTo(16)
        expect(bounds.x + bounds.width - field.x - field.width).toBeCloseTo(16)
        await expect(fit).toHaveText('')
        await expect(fit.locator('svg')).toBeVisible()
        const icon = (await fit.locator('svg').boundingBox())!
        const button = (await fit.boundingBox())!
        expect(icon.x + icon.width / 2).toBeCloseTo(button.x + button.width / 2, 0)
        await expect(fit).toHaveCSS('width', '44px')
        await expect(fit).toHaveCSS('height', '44px')
      } else await expect(fit).toHaveText('Fit to screen')
      const admin = chart.locator('.org-node[data-user-id="admin"]')
      await expect(admin).toBeInViewport({ratio:0.99})
      const before = (await admin.boundingBox())!
      // Even a drag starting on an avatar must pan rather than move that member.
      await admin.hover()
      await page.mouse.down()
      await page.mouse.move(before.x + before.width / 2 + 64, before.y + before.height / 2, {steps:5})
      await page.mouse.up()
      await expect.poll(async () => (await admin.boundingBox())!.x).toBeGreaterThan(before.x + 50)
      if (mobile) await fit.tap()
      else await fit.press('Enter')
      await expect.poll(async () => Math.abs((await admin.boundingBox())!.x - before.x)).toBeLessThan(1)
      for (const node of await nodes.all()) await expect(node).toBeInViewport({ratio:0.99})
      expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).orgChart, STORAGE_KEY)).toEqual(chartMembers)
      await page.screenshot({path:testInfo.outputPath('org-viewer.png')})

      await find.fill('Kevin')
      await find.press('Enter')
      await expect.poll(async () => (await admin.boundingBox())!.width).toBeGreaterThan(before.width)
      for (const name of ['Employees', 'Org chart']) {
        if (mobile) await page.getByRole('button', {name:'Open navigation'}).tap()
        const link = page.getByRole('region', {name:'People', exact:true}).getByRole('link', {name})
        if (mobile) await link.tap()
        else await link.click()
        await expect(page.getByRole('main').getByRole('heading', {level:1})).toHaveText(name)
      }
      await expect.poll(() => admin.boundingBox()).toMatchObject({
        x:expect.closeTo(before.x, 0), y:expect.closeTo(before.y, 0), width:expect.closeTo(before.width, 0),
      })
    })

    test('org chart resize and Fit to screen animate unless motion is reduced', async ({page}) => {
      await profile(page, 'admin', {...createSeed(), orgChart:chartMembers})
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#org-chart')
      const viewport = page.locator('.org-viewport')
      const manager = viewport.locator('.org-node[data-user-id="admin"]')
      const fit = page.getByRole('button', {name:'Fit to screen'})
      const activateFit = () => mobile ? fit.tap() : fit.press('Enter')
      const width = () => manager.evaluate(node => node.getBoundingClientRect().width)
      await expect(manager).toBeInViewport({ratio:0.99})
      const initial = page.viewportSize()!
      const fitted = await width()

      async function checkFit(action: () => Promise<void>, animated: boolean) {
        // Record the actual pill geometry in the browser. A quick transition can
        // finish before Playwright returns from a tap or a viewport change.
        const start = await width()
        const sample = await manager.evaluateHandle(node => {
          const widths: number[] = []
          let frame = requestAnimationFrame(read)
          function read() {
            widths.push(node.getBoundingClientRect().width)
            frame = requestAnimationFrame(read)
          }
          return () => {
            cancelAnimationFrame(frame)
            return widths
          }
        })
        await action()
        await expect.poll(width).toBeCloseTo(fitted, 0)
        const widths = await sample.evaluate(stop => stop())
        await sample.dispose()
        const between = widths.filter(value => value > Math.min(start, fitted) + 1 && value < Math.max(start, fitted) - 1)
        if (animated) expect(between.length).toBeGreaterThan(0)
        else expect(between).toEqual([])
      }

      await page.setViewportSize({...initial, width:mobile ? 480 : 1000})
      await expect.poll(width).not.toBeCloseTo(fitted, 0)
      await page.emulateMedia({reducedMotion:'no-preference'})
      await checkFit(() => page.setViewportSize(initial), true)
      for (const animated of [true, false]) {
        await page.emulateMedia({reducedMotion:'reduce'})
        await viewport.press('-')
        await expect.poll(width).toBeLessThan(fitted - 5)
        if (animated) await page.emulateMedia({reducedMotion:'no-preference'})
        await checkFit(activateFit, animated)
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

test('desktop wheel zoom stays inside the org chart bounds, including over Fit', async ({page}) => {
  await profile(page, 'admin', {...createSeed(), orgChart:chartMembers})
  await page.goto('./dashboard.html#org-chart')
  const canvas = page.locator('.org-viewport')
  const node = page.locator('.org-node').first()
  const zoom = () => node.evaluate(el => el.getBoundingClientRect().width / parseFloat(getComputedStyle(el).width))
  await canvas.hover()
  const start = await zoom()
  await page.mouse.wheel(0, 120)
  await expect.poll(zoom).toBeLessThan(start)
  await page.getByRole('button', {name:'Fit to screen'}).hover()
  await page.mouse.wheel(0, -4000)
  await expect.poll(zoom).toBeCloseTo(2.5)
  // Pinching on a desktop trackpad produces a cancelable Ctrl+wheel event.
  const canceled = await canvas.evaluate(el => {
    const {x, y} = el.getBoundingClientRect()
    return !el.dispatchEvent(new WheelEvent('wheel', {ctrlKey:true, bubbles:true, cancelable:true,
      clientX:x + 80, clientY:y + 80, deltaY:4000}))
  })
  expect(canceled).toBe(true)
  await expect.poll(zoom).toBeCloseTo(.25)
  await page.getByRole('region', {name:'People', exact:true}).getByRole('link', {name:'Org chart'}).click()
  await expect.poll(zoom).toBeCloseTo(start)
})

test('org chart zoom reverses at the displayed scale and a drag interrupts Fit', async ({page}) => {
  await profile(page, 'admin', {...createSeed(), orgChart:chartMembers})
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.clock.install({time:new Date('2026-01-01T12:00:00Z')})
  await page.goto('./dashboard.html#org-chart')
  const canvas = page.locator('.org-viewport')
  const person = canvas.locator('.org-node').first()
  await expect(person).toBeInViewport()
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
  const bounds = (await canvas.boundingBox())!
  const clientX = bounds.x + bounds.width / 2, clientY = bounds.y + bounds.height / 2
  const width = () => person.evaluate(node => node.getBoundingClientRect().width)
  const wheel = async (deltaY: number) => {
    await canvas.dispatchEvent('wheel', {deltaY, clientX, clientY})
    await page.clock.runFor(48)
    return width()
  }
  const initial = await width()
  const outward = await wheel(450)
  expect(outward).toBeLessThan(initial)
  expect(await wheel(-80)).toBeGreaterThan(outward)
  await page.clock.runFor(300)
  const beforeFit = await width()
  await page.getByRole('button', {name:'Fit to screen'}).press('Enter')
  await page.clock.runFor(48)
  const duringFit = await width()
  expect(duringFit).toBeGreaterThan(beforeFit)
  expect(duringFit).toBeLessThan(initial)
  await page.mouse.move(clientX, clientY)
  await page.mouse.down()
  await page.mouse.move(clientX + 60, clientY)
  await page.mouse.up()
  await page.clock.runFor(300)
  expect(await width()).toBeCloseTo(duringFit)
})

test('Tab queues people in order and either click order connects reports to one manager', async ({page}, testInfo) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await profile(page, 'admin')
  await page.goto('./dashboard.html#org-chart')
  const chart = page.locator('.org-chart')
  const search = chart.getByRole('combobox', {name:'Search workspace users'})
  const queue = chart.locator('.org-pending')
  const fit = chart.getByRole('button', {name:'Fit to screen'})
  for (const name of ['Kevin', 'Alex', 'Kyle']) {
    await search.fill(name)
    await search.press('Tab')
    await expect(search).toBeFocused()
    await expect(search).toHaveValue('')
  }
  await expect(queue).toHaveText([/Kevin McCarthy.*Workspace admin/, /Alex Morgan.*Operations/, /Kyle McCarthy.*Finance/])
  await expect(fit).toBeDisabled()
  await expect(chart.locator('.org-node')).toHaveCount(0)
  await page.screenshot({path:testInfo.outputPath('org-queue.png')})
  const area = (await chart.locator('.org-viewport').boundingBox())!
  async function place(id: string, x: number, y: number) {
    await chart.locator('.org-pending[data-user-id="' + id + '"]').hover()
    await page.mouse.down()
    await page.mouse.move(area.x + x * area.width, area.y + y * area.height, {steps:8})
    await page.mouse.up()
    const node = chart.locator('.org-node[data-user-id="' + id + '"]')
    await expect(node).toBeInViewport({ratio:0.99})
    return node
  }
  const manager = await place('admin', 0.65, 0.22)
  const left = await place('ops', 0.48, 0.64)
  const right = await place('finance', 0.82, 0.64)
  await expect(queue).toHaveCount(0)
  await left.click()
  await expect(left).toHaveAttribute('aria-pressed', 'true')
  await manager.click()
  const trunk = chart.locator('.org-connections path[data-parent-id="admin"]')
  await expect(trunk).toHaveCount(1)
  await manager.click()
  await right.click()
  const dots = chart.locator('.org-dots circle')
  await expect(dots).toHaveCount(3)
  await expect(trunk).toHaveCount(1)
  await fit.click()
  for (const [node, side] of [[manager,'bottom'], [left,'top'], [right,'top']] as const) {
    const id = await node.getAttribute('data-user-id')
    const dot = chart.locator('.org-dots circle[data-user-id="' + id + '"][data-side="' + side + '"]')
    const pill = (await node.boundingBox())!
    const port = (await dot.boundingBox())!
    expect(Math.abs(port.x + port.width / 2 - pill.x - pill.width / 2)).toBeLessThan(1)
    expect(Math.abs(port.y + port.height / 2 - pill.y - (side === 'bottom' ? pill.height : 0))).toBeLessThan(1)
  }
  await page.screenshot({path:testInfo.outputPath('org-connected.png')})
  await page.reload()
  await expect(trunk).toHaveCount(1)
  await expect(dots).toHaveCount(3)

  await left.click()
  await page.keyboard.press('Backspace')
  await expect(left).toHaveCount(0)
  await right.click()
  await search.fill('Alex')
  await search.press('Backspace')
  await expect(search).toHaveValue('Ale')
  await chart.locator('.org-viewport').focus()
  await expect(right).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Backspace')
  await expect(right).toHaveCount(0)
  await expect(manager).toHaveCount(1)
  await expect(trunk).toHaveCount(0)
})

test.describe('Org chart touch navigation', () => {
  test.use({hasTouch:true, viewport:{width:390, height:844}, reducedMotion:'reduce'})
  test('pinching over the chart zooms only the chart and Fit restores it @cdp', async ({page, context}) => {
    await profile(page, 'admin', {...createSeed(), orgChart:chartMembers})
    await page.goto('./dashboard.html#org-chart')
    const fit = page.getByRole('button', {name:'Fit to screen'})
    await fit.tap()
    const area = (await page.locator('.org-viewport').boundingBox())!
    const node = page.locator('.org-node').first()
    const width = async () => (await node.boundingBox())!.width
    const start = await width()
    const touch = await context.newCDPSession(page)
    const fingers = (radius: number) => [-1, 1].map((side, id) => ({
      id, x:area.x + area.width / 2 + radius * side, y:area.y + area.height / 2,
    }))
    await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:fingers(45)})
    await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:fingers(95)})
    await expect.poll(width).toBeGreaterThan(start * 1.5)
    await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:fingers(45)})
    await expect.poll(width).toBeLessThan(start * 1.2)
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
    const x = async () => (await node.boundingBox())!.x
    const previous = await x()
    const finger = {x:area.x + area.width / 2, y:area.y + area.height / 2}
    await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[finger]})
    await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{...finger, x:finger.x + 70}]})
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
    await expect.poll(x).toBeGreaterThan(previous + 40)
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1)
    await fit.tap()
    await expect.poll(width).toBeCloseTo(start, 0)
  })
})

test('People eligibility, user grants and revocation update another tab', async ({page, context}) => {
  await profile(page, 'admin')
  await page.goto('./dashboard.html#employees')
  const viewer = await context.newPage()
  await viewer.goto('./dashboard.html#employees')
  const heading = viewer.getByRole('main').getByRole('heading')
  await expect(heading).toHaveText('Access restricted')
  await expect(viewer.locator('a[href="#employees"]')).toHaveCount(0)

  await page.bringToFront()
  await openSettings(page)
  const settings = page.getByRole('dialog', {name:'Settings'})
  const roles = settings.getByRole('button', {name:'Roles', exact:true})
  const people = settings.getByRole('group', {name:'People', exact:true})
  const view = people.getByRole('switch', {name:'View org chart'})
  const edit = people.getByRole('switch', {name:'Edit org chart'})
  const employees = people.getByRole('switch', {name:'View employees'})
  const save = settings.getByRole('button', {name:'Save role'})
  await roles.click()
  await openRolePermissions(page, 'Operations')
  await expect(people.locator('strong')).toHaveText(['View org chart', 'Edit org chart', ...titles.slice(1).map(title => 'View ' + title.toLowerCase())])
  await expect(edit).toBeDisabled()
  await view.check()
  await edit.check()
  await employees.check()
  await save.click()
  await expect(save).toHaveCount(0)
  await expect(heading).toHaveText('Access restricted')
  await settings.getByRole('button', {name:'Users', exact:true}).click()
  await openMemberPermissions(page, 'Alex Morgan')
  await expect(people.getByRole('switch')).toHaveCount(3)
  await expect(edit).toBeDisabled()
  await view.check()
  await edit.check()
  await employees.check()
  await settings.getByRole('button', {name:'Save permissions'}).click()
  await expect(heading).toHaveText('Employees')
  const links = viewer.getByRole('region', {name:'People'}).getByRole('link')
  await expect(links).toHaveText(['Org chart', 'Employees'])
  await viewer.bringToFront()
  await links.first().click()
  await expect(viewer.getByRole('combobox', {name:'Search workspace users'})).toBeVisible()
  await page.bringToFront()
  await roles.click()
  await openRolePermissions(page, 'Operations')
  await view.uncheck()
  await expect(edit).not.toBeChecked()
  await employees.uncheck()
  await save.click()
  await expect(heading).toHaveText('Access restricted')
  await expect(viewer.locator('a[href="#org-chart"]')).toHaveCount(0)
  await expect(viewer.locator('a[href="#employees"]')).toHaveCount(0)
})

test('mobile search locates placed people without exposing the editor', async ({page}) => {
  await page.setViewportSize({width:375, height:760})
  await profile(page, 'admin', {...createSeed(), orgChart:chartMembers.slice(0,2)})
  await page.goto('./dashboard.html#org-chart')
  const find = page.getByRole('combobox', {name:'Find on chart'})
  const report = page.locator('.org-node[data-user-id="ops"]')
  const fit = page.getByRole('button', {name:'Fit to screen'})
  await fit.click()
  const before = (await report.boundingBox())!
  await find.click()
  await expect(page.getByRole('option')).toHaveCount(2)
  await find.fill('Alex')
  await find.press('Enter')
  await expect(report).toHaveAttribute('data-located','true')
  await expect(report).toBeInViewport({ratio:0.99})
  await expect.poll(async () => (await report.boundingBox())!.width).toBeGreaterThan(before.width)
  await expect(page.getByRole('button', {name:'Remove from chart'})).toHaveCount(0)
  await expect(page.locator('.org-pending')).toHaveCount(0)
  await fit.click()
  await expect(report).not.toHaveAttribute('data-located')
  await expect.poll(async () => (await report.boundingBox())!.width).toBeCloseTo(before.width, 0)
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).orgChart, STORAGE_KEY)).toEqual(chartMembers.slice(0,2))
})

test('org chart keyboard editing handles level peers, movement and removal', async ({page}) => {
  const [manager, report] = chartMembers
  const state = {...createSeed(), orgChart:[manager, {userId:report.userId, x:340, y:manager.y}]}
  await profile(page, 'admin', state)
  await page.goto('./dashboard.html#org-chart')
  const parent = page.locator('.org-node[data-user-id="admin"]')
  const child = page.locator('.org-node[data-user-id="ops"]')
  await parent.press('Enter')
  await child.press('Enter')
  const links = page.locator('.org-connections path')
  await expect(page.locator('.org-chart [role=status]')).toHaveText('Move the manager above the other person to connect them.')
  await expect(links).toHaveCount(0)
  const savedReport = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).orgChart[1], STORAGE_KEY)
  await child.press('ArrowDown')
  await expect.poll(savedReport).toMatchObject({y:manager.y + 20})
  await expect(page.locator('.org-chart [role=status]')).not.toContainText('Move the manager')
  await child.press('Enter')
  await expect(links).toHaveCount(1)
  await child.press('ArrowLeft')
  await expect.poll(savedReport).toEqual({userId:'ops', x:320, y:manager.y + 20, parentId:'admin'})
  await parent.press('Enter')
  await child.press('Enter')
  await expect(links).toHaveCount(0)
  await child.press('Delete')
  await expect(child).toHaveCount(0)
  await expect(page.locator('.org-viewport')).toBeFocused()
  const search = page.getByRole('combobox', {name:'Search workspace users'})
  await search.fill('Alex')
  await search.press('Tab')
  await page.locator('.org-pending').press('Enter')
  await expect(child).toBeFocused()
  await child.press('Enter')
  await page.getByRole('button', {name:'Remove from chart'}).click()
  await expect(child).toHaveCount(0)
  await expect(parent).toHaveCount(1)
})
