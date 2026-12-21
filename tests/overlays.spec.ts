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
      test(density + ' Relay filter shares the notification picker', async ({page}) => {
        await page.addInitScript(choice => {
          sessionStorage['forgeworks.session.user.v1'] = 'admin'
          localStorage.setItem('codename.density.v1.demo/admin',choice)
        },density)
        await page.goto('./dashboard.html#relay')
        const filter = page.getByRole('combobox',{name:'Filter conversations'})
        const geometry = (select:Locator) => select.evaluate(el => {
          const style = getComputedStyle(el)
          const option = getComputedStyle(el.querySelector('option')!)
          const svg = getComputedStyle(el.nextElementSibling!)
          return [style.width,style.height,style.borderRadius,style.backgroundColor,svg.width,svg.color,
            option.fontSize,option.minHeight,option.padding,option.borderRadius,option.color,option.backgroundColor]
        })
        await expect(filter).toHaveCSS('height',target + 'px')
        const initial = await geometry(filter)
        await expect(filter.locator('option')).toHaveText(['All (0 unread)','Chat (0 unread)','Email (0 unread)'])
        if (await page.evaluate(() => CSS.supports('appearance','base-select'))) {
          if (mobile) await filter.tap()
          else await filter.click()
          await expect(filter.locator('option').first()).toHaveCSS('min-height',target + 'px')
          await page.keyboard.press('Escape')
          await expect(filter).toBeFocused()
        }
        await filter.selectOption('Email')
        await expect(page.getByText('No matching messages')).toBeVisible()
        await expect(filter).toHaveAttribute('data-active','true')
        await page.getByRole('button',{name:'Show all messages'}).click()
        await expect(filter).toHaveValue('All')
        await page.locator('.bell-button').click()
        const notifications = page.getByRole('combobox',{name:'Filter notifications'})
        await expect(notifications).toBeVisible()
        expect(await geometry(notifications)).toEqual(initial)
      })
      test(density + ' keeps menu, tooltip and confirmation geometry consistent', async ({page}) => {
        await page.emulateMedia({colorScheme: compact !== mobile ? 'light' : 'dark'})
        await page.addInitScript(choice => {
          sessionStorage['forgeworks.session.user.v1'] = 'admin'
          localStorage.setItem('codename.density.v1.demo/admin',choice)
        }, density)
        await page.goto('./dashboard.html#approvals')
        const approve = page.getByRole('button',{name:'Approve',exact:true}).first()
        await approve.click()
        const dialog = page.getByRole('dialog',{name:'Approve purchase request'})
        await expect(dialog).toBeInViewport({ratio:1})
        await expect(dialog).toHaveAccessibleDescription(/REQ-1043/)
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
        await checkMenu(menu,menu.getByRole('menuitem').first(),target,inset)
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
