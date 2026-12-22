import { openPreferences } from './settings'
import { expect, test, type Locator } from '@playwright/test'

// Keep the public design roles, not just the snapshotted default theme, under test.
async function checkMenu(container: Locator, row: Locator, height: number, inset: number) {
  await expect(container).toBeInViewport({ratio: 1})
  await expect(container).toHaveCSS('border-radius','12px')
  await expect(container).toHaveCSS('border-top-width','1px')
  await expect(container).not.toHaveCSS('box-shadow','none')
  await expect(row).toHaveCSS('font-size','14px')
  await expect(row).toHaveCSS('min-height', height + 'px')
  await expect(row).toHaveCSS('padding', '4px ' + inset + 'px')
  await expect(row).toHaveCSS('align-items','center')
  await expect(row).toHaveCSS('border-radius','7px')
}

for (const width of [1440, 320]) {
  const mobile = width === 320
  test.describe('Floating surfaces at ' + width, () => {
    test.use({hasTouch:mobile, viewport:{width, height:mobile ? 640 : 900}, reducedMotion:'reduce'})
    test('Relay keyboard tooltips stay on desktop and dismiss on activation', async ({page}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const tip = page.getByRole('tooltip')
      const search = page.getByRole('button',{name:'Search thread'})
      const add = page.getByRole('button',{name:'Add member'})
      const attach = page.getByRole('button',{name:'Attach files'})
      await search.focus()
      if (mobile) {
        await expect(tip).toHaveCount(0)
        await search.tap()
        await expect(page.getByRole('searchbox',{name:'Search thread'})).toBeFocused()
        await expect(tip).toHaveCount(0)
        return
      }
      await expect(tip).toHaveText('Search thread')
      await search.press('Enter')
      await expect(tip).toHaveCount(0)
      await page.keyboard.press('Escape')
      await add.focus()
      await expect(tip).toHaveText('Add member')
      await add.press('ArrowDown')
      await expect(page.getByRole('menu',{name:'Add workspace member'})).toBeVisible()
      await expect(tip).toHaveCount(0)
      await page.keyboard.press('Escape')
      await attach.focus()
      await expect(tip).toHaveText('Attach files')
      expect((await tip.boundingBox())!.y).toBeLessThan((await attach.boundingBox())!.y)
      await page.keyboard.press('Escape')
      await expect(tip).toHaveCount(0)
    })

    for (const density of ['Standard','Compact']) {
      const compact = density === 'Compact'
      const target = mobile ? 44 : compact ? 32 : 36
      const inset = !mobile && compact ? 8 : 12
      const pad = mobile || compact ? 16 : 24
      const gap = !mobile && compact ? 12 : 16
      test(density + ' model allowance dialog supports keyboard dismissal and returns focus', async ({page}) => {
        await page.emulateMedia({colorScheme: compact !== mobile ? 'light' : 'dark'})
        await page.addInitScript(choice => {
          sessionStorage['forgeworks.session.user.v1'] = 'admin'
          localStorage.setItem('codename.density.v1.demo/admin',choice)
        },density)
        await page.goto('./dashboard.html#agent')
        if (mobile) await page.locator('.mobile-toggle').tap()
        await openPreferences(page)
        const settings = page.getByRole('dialog',{name:'Settings'})
        const button = (name:string) => settings.getByRole('button',{name,exact:true})
        await button('Workspace model').click()
        await settings.getByRole('switch',{name:'AI features'}).click()
        await button('Anthropic').press('Enter')
        await settings.getByLabel('API key',{exact:true}).fill('demo-key')
        await button('Save').click()
        await button('Allowances').click()
        const trigger = button('Edit allowance for Kevin McCarthy')
        await trigger.press('Enter')
        const modal = page.getByRole('dialog',{name:'Kevin McCarthy'})
        await expect(modal).toBeInViewport({ratio:.99})
        if (mobile) await expect(page.locator('html')).toHaveCSS('overflow-y','hidden')
        await expect(modal.getByRole('heading')).toBeFocused()
        await expect(modal.getByRole('heading')).toHaveCSS('outline-style','none')
        await expect(modal.getByRole('button',{name:'Close dialog'})).not.toBeFocused()
        await modal.getByLabel('Monthly allowance (USD)').fill('45')
        if (mobile) await page.setViewportSize({width,height:380})
        const save = modal.getByRole('button',{name:'Save'})
        await save.scrollIntoViewIfNeeded()
        await expect(save).toBeInViewport({ratio:.99})
        await page.keyboard.press('Escape')
        await expect(modal).toHaveCount(0)
        if (mobile) await expect(page.locator('html')).toHaveCSS('overflow-y','auto')
        await expect(trigger).toBeFocused()
        await expect(trigger).toHaveCSS('outline-width','2px')
        await expect(settings.getByText('$15.00')).toHaveCount(3)
      })
      test(density + ' Relay toolbar follows display density', async ({page}) => {
        await page.addInitScript(choice => {
          sessionStorage['forgeworks.session.user.v1'] = 'admin'
          localStorage.setItem('codename.density.v1.demo/admin',choice)
        },density)
        await page.goto('./dashboard.html#relay')
        const toolbar = page.locator('.conversation-tools')
        await expect(toolbar.getByRole('combobox')).toHaveAccessibleName('Search Relay')
        const actions = toolbar.getByRole('button')
        await expect(actions).toHaveCount(2)
        await expect(actions.first()).toHaveAccessibleName('Mark all as read')
        await expect(actions.last()).toHaveAccessibleName('New')
        for (const action of await actions.all()) await expect(action).toHaveCSS('height',target + 'px')
      })
      test(density + ' keeps menu, tooltip and confirmation geometry consistent', async ({page,browserName}) => {
        await page.emulateMedia({colorScheme: compact !== mobile ? 'light' : 'dark'})
        await page.addInitScript(choice => {
          sessionStorage['forgeworks.session.user.v1'] = 'admin'
          localStorage.setItem('codename.density.v1.demo/admin',choice)
        }, density)
        await page.goto('./dashboard.html#approvals')
        const approve = page.getByRole('button',{name:'Approve',exact:true}).first()
        const use = (item:Locator) => mobile ? item.tap() : item.click()
        await use(approve)
        const dialog = page.getByRole('dialog',{name:'Approve purchase request'})
        await expect(dialog).toBeInViewport({ratio:1})
        await expect(dialog).toHaveAccessibleDescription(/REQ-1043/)
        const title = dialog.getByRole('heading')
        const close = dialog.getByRole('button',{name:'Close dialog'})
        await expect(title).toBeFocused()
        await expect(title).toHaveCSS('outline-style','none')
        await expect(dialog).toHaveCSS('outline-style','none')
        await expect(close).toHaveCSS('outline-style','none')
        await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
        await expect(close).toBeFocused()
        await expect(close).toHaveCSS('outline-width','2px')
        const body = dialog.locator('.ui-dialog-body')
        const actions = body.locator('.ui-dialog-actions')
        await expect(body.getByRole('heading')).toHaveCSS('font-size', mobile ? '20px' : '24px')
        await expect(body).toHaveCSS('gap',gap + 'px')
        await expect(actions).toHaveCSS('gap','8px')
        const button = actions.getByRole('button',{name:'Confirm approval'})
        await expect(button).toHaveCSS('height', target + 'px')
        const padding = await dialog.evaluate(el => {
          const outer = el.getBoundingClientRect()
          const head = el.querySelector('header')!.getBoundingClientRect()
          const end = el.querySelector('.ui-dialog-actions')!.getBoundingClientRect()
          return [head.left - outer.left,head.top - outer.top,outer.right - head.right,outer.bottom - end.bottom].map(n => Math.round(n) - 1)
        })
        expect(padding).toEqual([pad,pad,pad,pad])
        if (mobile) {
          expect((await button.boundingBox())!.width).toBe((await actions.boundingBox())!.width)
          await expect(button).toHaveCSS('justify-content','center')
        }
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        // Follow keyboard use with a pointer open and close, including WebKit's
        // tendency to retain focus-visible on programmatic restoration.
        await approve.press('Enter')
        await expect(title).toBeFocused()
        await use(close)
        await expect(dialog).toHaveCount(0)
        await expect(approve).toHaveCSS('outline-style','none')
        if (mobile) await page.getByRole('button',{name:'Open navigation'}).tap()
        else {
          await page.locator('.bell-button').hover()
          const tip = page.getByRole('tooltip')
          await expect(tip).toBeInViewport({ratio:1})
          await expect(tip).toHaveCSS('min-height',compact ? '28px' : '32px')
          await expect(tip).toHaveCSS('padding','4px ' + inset + 'px')
          await expect(tip).toHaveCSS('font-size','12px')
          await page.keyboard.press('Escape')
          await expect(tip).toHaveCount(0)
        }
        const account = page.getByRole('button',{name:/^Settings, currently /})
        await account.press('Enter')
        const menu = page.getByRole('menu',{name:'Account'})
        const first = menu.getByRole('menuitem').first()
        await checkMenu(menu,first,target,inset)
        await expect(first).toHaveCSS('outline-width','2px')
        await page.keyboard.press('Escape')
        await use(account)
        await expect(first).toBeFocused()
        await expect(first).toHaveCSS('outline-style','none')
        await expect(first).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
        if (mobile) {
          // WebKit used to paint the drawer's lower fade across the admin menu.
          await expect(menu.getByRole('menuitem')).toHaveCount(3)
          const rendered = await menu.screenshot()
          const withoutFade = await menu.screenshot({style:'.nav-panel::after { visibility:hidden; }'})
          expect(rendered.equals(withoutFade)).toBe(true)
          await page.setViewportSize({width:640,height:220})
          const closeDrawer = (await page.locator('.menu-close').boundingBox())!
          expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(closeDrawer.y + closeDrawer.height)
        }
        await page.keyboard.press('ArrowDown')
        await expect(menu.getByRole('menuitem').nth(1)).toHaveCSS('outline-width','2px')
        if (mobile) {
          await page.keyboard.press('ArrowDown')
          await expect(menu.getByRole('menuitem',{name:'Log out'})).toBeInViewport({ratio:1})
          await page.setViewportSize({width,height:640})
        }
        await page.keyboard.press('Escape')
        await expect(account).toBeFocused()
        if (mobile) await page.locator('.menu-close').tap()
        await page.goto('./dashboard.html#agent')
        const model = page.locator('#main-content .composer-model')
        await model.press('ArrowDown')
        const picker = page.getByRole('dialog',{name:'Model and effort'})
        await checkMenu(picker,picker.locator('.agent-models button').first(),target,inset)
        await page.keyboard.press('Escape')
        await expect(model).toBeFocused()
      })
    }
  })
}
