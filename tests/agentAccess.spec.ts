import { expect, test, type Locator, type Page } from '@playwright/test'
import { openMemberPermissions, openSettings } from './settings'

async function profile(page: Page, id: string, scheme: 'light' | 'dark') {
  await page.emulateMedia({colorScheme:scheme})
  await page.addInitScript(({id, scheme}) => {
    sessionStorage.setItem('forgeworks.session.user.v1', id)
    localStorage.setItem('codename.navigation.v1.' + id + '.sidebar.compact', scheme === 'dark' ? 'compact' : 'full')
    localStorage.setItem('codename.home.' + id, 'agent')
    localStorage.setItem('codename.bindings.v1.' + id, JSON.stringify({agent:'B'}))
  }, {id, scheme})
}

async function noAgent(page: Page) {
  await expect(page.locator('.workspace')).toBeAttached()
  await expect(page.locator('a[href="#agent"], .agent-button, #agent-panel, .agent-chat, .chat-tabs, .agent-picker')).toHaveCount(0)
  await expect(page).not.toHaveTitle(/^Agent/)
}

for (const mobile of [false, true]) {
  test.describe((mobile ? 'Mobile' : 'Desktop') + ' Agent access', () => {
    test.use({hasTouch:mobile, viewport:mobile ? {width:360,height:780} : {width:1280,height:840}})
    const click = (control:Locator) => mobile ? control.tap() : control.click()
    async function settings(page:Page) {
      await page.bringToFront()
      const drawer = page.locator('.mobile-toggle')
      if (mobile && await drawer.getAttribute('aria-expanded') === 'false') await drawer.tap()
      await openSettings(page)
      return page.getByRole('dialog',{name:'Settings'})
    }
    async function section(page:Page, name:string) {
      const dialog = await settings(page)
      await click(dialog.getByRole('button',{name,exact:true}))
      return dialog
    }
    async function close(dialog:Locator) {
      await click(dialog.getByRole('button',{name:'Close settings'}))
      await expect(dialog).toHaveCount(0)
    }

    for (const scheme of ['light','dark'] as const) {
      test('AI off suppresses home, shortcuts and direct links in ' + scheme, async ({page}) => {
        await profile(page,'ops',scheme)
        await page.goto('./dashboard.html')
        await noAgent(page)
        await page.keyboard.press('b')
        await expect(page).not.toHaveURL(/#agent/)
        const general = await section(page,'General')
        await expect(general.locator('select[aria-label="Default home view"]')).toHaveValue('')
        await expect(general.locator('option[value="agent"], .agent-skills')).toHaveCount(0)
        await expect(general.locator('#settings-sections')).not.toContainText('Skills')
        if (!mobile) {
          await click(general.getByRole('button',{name:'Key bindings'}))
          await expect(general).not.toContainText('Agent')
          await general.getByRole('button',{name:/^Toggle notifications,/}).click()
          await page.keyboard.press('b')
          await expect(general.getByRole('alert')).toHaveCount(0)
          await expect(general.getByRole('button',{name:/^Toggle notifications,/})).toHaveText('B')
        }
        await close(general)
        await page.goto('./dashboard.html#/agent')
        await expect(page.getByRole('heading',{name:'Access restricted'})).toBeVisible()
        await noAgent(page)
      })

      test('switch, explicit grants and live revocation in ' + scheme, async ({page,context}) => {
        const admin = page
        const employee = await context.newPage()
        const finance = await context.newPage()
        for (const [profilePage,id] of [[admin,'admin'],[employee,'ops'],[finance,'finance']] as const) {
          await profile(profilePage,id,scheme)
          await profilePage.goto('./dashboard.html#agent')
          await expect(profilePage.locator('main h1')).toHaveText('Access restricted')
          await noAgent(profilePage)
        }
        const power = admin.getByRole('switch',{name:'AI features'})
        const dialog = await section(admin,'Workspace model')
        await expect(power).not.toBeChecked()
        await expect(dialog.locator('#settings-sections')).not.toContainText('Skills')
        await click(power)
        await expect(power).toBeChecked()
        await expect(admin.locator('#main-content .composer-model')).toHaveText('codename model')
        await expect(dialog.locator('#settings-sections')).toContainText('Skills')
        await noAgent(employee)
        await noAgent(finance)
        await close(dialog)

        const users = await section(admin,'Users')
        const alex = await openMemberPermissions(admin,'Alex Morgan')
        const builtin = alex.getByRole('switch',{name:'codename model'})
        await expect(builtin).not.toBeChecked()
        await expect(alex.getByRole('switch',{name:'Workspace model'})).not.toBeChecked()
        await click(builtin)
        await click(alex.getByRole('button',{name:'Save permissions'}))
        await expect(employee.locator('#main-content .composer-model')).toHaveText('codename model')
        await noAgent(finance)
        await close(users)

        await employee.bringToFront()
        await employee.goto('./dashboard.html')
        await expect(employee.getByLabel('Message Agent')).toBeVisible()
        if (mobile) {
          await employee.locator('.mobile-toggle').tap()
          await expect(employee.getByRole('link',{name:'Agent',exact:true})).toBeVisible()
          await employee.getByRole('button',{name:'Close navigation'}).tap()
          await employee.goto('./dashboard.html#catalog')
          await employee.keyboard.press('b')
          await expect(employee).toHaveURL(/#agent$/)
        } else {
          await expect(employee.getByRole('link',{name:'Agent',exact:true})).toBeVisible()
          await employee.keyboard.press('b')
          await expect(employee.locator('#agent-panel').getByLabel('Message Agent')).toBeVisible()
        }

        await section(admin,'Workspace model')
        await click(power)
        await expect(power).not.toBeChecked()
        await noAgent(admin)
        await noAgent(employee)
        await noAgent(finance)
        await click(power)
        await expect(employee.locator('#main-content .composer-model')).toHaveText('codename model')
        if (!mobile) await expect(employee.locator('.agent-button')).toHaveAttribute('aria-expanded','false')
        await noAgent(finance)
        await close(dialog)
        await section(admin,'Users')
        await openMemberPermissions(admin,'Alex Morgan')
        await click(builtin)
        await click(alex.getByRole('button',{name:'Save permissions'}))
        await noAgent(employee)
        await expect(employee.getByRole('heading',{name:'Access restricted'})).toBeVisible()
      })
    }
  })
}
