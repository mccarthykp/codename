import { checkPillPadding } from './pills'
import { expect, test, type Locator } from '@playwright/test'
import { createSeed } from '../src/core/seed'

for (const mobile of [false,true]) {
  test.describe(mobile ? 'Mobile Relay emoji' : 'Desktop Relay emoji', () => {
    test.use({
      viewport: mobile ? {width:320,height:660} : {width:1260,height:860},
      hasTouch:mobile, colorScheme:mobile ? 'dark' : 'light',
    })
    const select = (locator:Locator) => mobile ? locator.tap() : locator.click()

    test('chat supports keyboard shortcodes and preserves picker tone across conversations', async ({page}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const chat = page.getByRole('textbox', {name:'Message Kevin McCarthy'})
      await chat.fill('Check 12:30')
      const list = page.getByRole('listbox', {name:'Emoji suggestions'})
      await expect(list).toHaveCount(0)
      await chat.fill('Before  after')
      await chat.evaluate(node => (node as HTMLTextAreaElement).setSelectionRange(7, 7))
      await chat.pressSequentially(':thumbsup')
      await expect(list.getByRole('option').first()).toContainText(':thumbsup:')
      await chat.press('Tab')
      await expect(chat).toHaveValue('Before 👍 after')
      await chat.pressSequentially(':skin-tone-3:')
      await expect(chat).toHaveValue('Before 👍🏼 after')
      await chat.fill('Hi :smile:')
      await expect(chat).toHaveValue('Hi 😄')
      await chat.fill('Hello :smil')
      await chat.press('ArrowDown')
      await expect(list.getByRole('option').nth(1)).toHaveAttribute('aria-selected','true')
      await chat.press('Escape')
      await expect(list).toHaveCount(0)
      await expect(chat).toHaveValue('Hello :smil')

      await chat.fill('Hi there')
      await chat.evaluate(node => (node as HTMLTextAreaElement).setSelectionRange(3,8))
      const add = page.getByRole('button',{name:'Add emoji'})
      await select(add)
      const picker = page.getByRole('dialog',{name:'Emoji picker'})
      const search = picker.getByRole('textbox', {name:'Search all emoji'})
      await expect(search).toHaveAttribute('placeholder','Search all emoji')
      expect((await search.boundingBox())!.y).toBeGreaterThan((await picker.locator('.emoji-groups').boundingBox())!.y)
      await expect(picker.locator('.emoji-grid button[aria-pressed]')).toHaveCount(0)
      await search.fill('1234567890')
      await expect(picker.getByRole('status')).toHaveText('No matching emoji')
      await search.fill('wave')
      const wave = picker.getByRole('button', {name:':wave:',exact:true})
      if (!mobile) {
        await wave.hover()
        await expect(page.getByRole('tooltip')).toHaveText(':wave:')
      }
      await select(picker.getByRole('button',{name:'Dark skin tone',exact:true}))
      await select(wave)
      await expect(chat).toHaveValue('Hi 👋🏿')
      await expect(chat).toBeFocused()
      await expect(picker).toHaveCount(0)

      await select(page.getByRole('button',{name:'Back to Relay'}))
      await select(page.locator('.message-contact').filter({hasText:'Kyle McCarthy'}))
      const other = page.getByRole('textbox', {name:'Message Kyle McCarthy'})
      await other.fill('Hello :smile')
      await expect(list).toBeVisible()
      await other.press('Tab')
      await expect(other).toHaveValue('Hello 😄')
      await select(add)
      await expect(picker.getByRole('button',{name:'Dark skin tone',exact:true})).toHaveAttribute('aria-pressed','true')
      await select(picker.getByRole('button',{name:'Animals & Nature'}))
      await select(picker.getByRole('button',{name:':monkey_face:'}))
      await expect(other).toHaveValue('Hello 😄🐵')
    })

    test('reactions toggle independently, share counts and remember only this user’s skin tone', async ({page,context}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const input = page.getByRole('textbox',{name:'Message Kevin McCarthy'})
      await input.pressSequentially('First order')
      await input.press('Enter')
      await expect(input).toHaveValue('')
      await expect(input).not.toBeFocused()

      const message = page.locator('.thread-entry').first()
      const trigger = message.getByRole('button',{name:'Add reaction'})
      const picker = page.getByRole('dialog',{name:'Emoji picker'})
      const divider = page.locator('.relay-composer .composer-divider')
      await expect(divider).toHaveCSS('border-inline-start-width','1px')
      const rightGap = () => message.evaluate(el => el.querySelector('.entry-meta')!.getBoundingClientRect().right -
        el.querySelector('.entry-controls')!.getBoundingClientRect().right)
      expect(Math.abs(await rightGap())).toBeLessThan(1)
      await expect(trigger).toHaveCSS('opacity','0')
      await expect(message.locator('.entry-stamp .icon-button')).toHaveCount(3)
      // On phones the whole message rises on arrival and as the reply bar
      // and first reaction appear. Measure both controls in the same frame.
      const header = () => trigger.evaluate((button, mobile) => {
        const stamp = button.closest('.entry-stamp')!.querySelector('time')!.getBoundingClientRect()
        const {x,y,width,height} = button.getBoundingClientRect()
        const origin = mobile ? button.closest('.thread-entry')!.getBoundingClientRect().top : 0
        return {action:{x, y:y-origin, width, height}, stampRight:stamp.right, stampCenter:stamp.top-origin+stamp.height/2}
      }, mobile)
      const {action, stampRight, stampCenter} = await header()
      expect(action.x).toBeGreaterThan(stampRight)
      expect(action.y + action.height/2).toBeCloseTo(stampCenter, 0)
      if (mobile) {
        const pointer = {pointerType:'touch', pointerId:1, isPrimary:true, clientX:30, clientY:60}
        await message.dispatchEvent('pointerdown', pointer)
        await message.dispatchEvent('pointermove',{...pointer, clientY:88})
        await page.waitForTimeout(500)
        await expect(trigger).toHaveCSS('opacity','0')
        await message.dispatchEvent('pointerdown', pointer)
        await expect(trigger).toHaveCSS('opacity','1')
        await message.dispatchEvent('pointerup', pointer)
        // At the bottom of the log the composer can move the revealed button
        // to the original press coordinates before the browser sends its click.
        await trigger.dispatchEvent('click',{detail:1})
        await expect(trigger).toHaveAttribute('aria-expanded','false')
        await expect(message).toHaveAttribute('data-selected','true')
        await select(message.getByRole('button',{name:'Reply',exact:true}))
        await expect(page.getByRole('textbox',{name:'Reply to Alex Morgan'})).toBeFocused()
        await expect(message).toHaveAttribute('data-selected','true')
      } else {
        await message.hover()
        await expect(trigger).toHaveCSS('opacity','1')
      }
      const background = await message.evaluate(el => getComputedStyle(el).backgroundColor)
      expect(background).not.toBe('rgba(0, 0, 0, 0)')
      await select(trigger)
      await expect(trigger).toHaveAttribute('aria-expanded','true')
      await expect(message).toHaveCSS('background-color',background)
      const cells = picker.locator('.emoji-grid button')
      const chips = message.locator('.reaction-chip')
      const category = picker.locator('.emoji-groups button[aria-pressed=true]')
      await expect(category).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
      await expect(category).toHaveCSS('color','rgb(255, 255, 255)')
      if (!mobile) {
        const other = picker.locator('.emoji-groups button[aria-pressed=false]').first()
        await other.hover()
        await expect(other).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
        await expect(other).toHaveCSS('color','rgb(255, 255, 255)')
      }
      await select(picker.getByRole('button',{name:'Medium skin tone',exact:true}))
      await page.evaluate(() => document.fonts.ready)
      // Highlighting a selected glyph must not move the surrounding grid.
      const position = () => cells.first().evaluate(cell => {
        const glyph = document.createRange()
        glyph.selectNodeContents(cell.firstChild!)
        const group = [cell.closest('.emoji-palette')!, cell, glyph]
        return group.map(n => {
          const {x,y,width,height} = n.getBoundingClientRect()
          return {x,y,width,height}
        })
      })
      const original = await position()
      expect(original[1].width).toBe(original[1].height)
      await expect(cells.first()).toHaveCSS('padding','8px')
      await select(cells.first())
      await checkPillPadding(chips)
      await expect(message.locator('.entry-stamp .icon-button')).toHaveCount(3)
      await expect(message.locator('.entry-actions .icon-button')).toHaveCount(1)
      await expect(message.getByRole('button',{name:'Add another reaction'})).toBeVisible()
      expect((await header()).action).toEqual({
        ...action, y:expect.closeTo(action.y, 2), height:expect.closeTo(action.height, 2),
      })
      await expect(cells.first()).toHaveCSS('padding','8px')
      await expect(cells.first()).toHaveAttribute('aria-pressed','true')
      await expect(picker.locator('.emoji-count')).toHaveCount(0)
      await expect(cells.first()).toHaveText(await chips.first().getAttribute('data-glyph') ?? '')
      expect(await position()).toEqual(original)
      await select(cells.nth(1))
      await expect(chips).toHaveCount(2)
      expect(Math.abs(await rightGap())).toBeLessThan(1)
      await expect(chips.last()).toHaveAttribute('data-glyph', (await cells.nth(1).innerText()).replace(/[\s0-9]+$/,''))
      await expect(picker).toBeVisible()
      await select(cells.nth(1))
      await expect(chips).toHaveCount(1)
      await expect(cells.nth(1).locator('.emoji-count')).toHaveCount(0)

      const recipient = await context.newPage()
      await recipient.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
      await recipient.goto('./dashboard.html#relay/with/ops')
      const theirs = recipient.locator('.reaction-chip')
      await expect(theirs).toHaveAttribute('aria-pressed','false')
      await select(theirs)
      await expect(theirs).toHaveAttribute('aria-pressed','true')
      await expect(chips).toContainText('2')
      await expect(cells.first()).toHaveText(await chips.first().getAttribute('data-glyph') ?? '')
      expect(await position()).toEqual(original)
      await expect(cells.first()).toHaveCSS('font-size','16px')
      const cell = (await cells.first().boundingBox())!
      // Firefox can report subpixel rounding at touch scale.
      expect(cell.width).toBeCloseTo(mobile ? 44 : 36, 3)
      expect(cell.height).toBeCloseTo(cell.width, 3)
      await expect(cells.first()).toHaveAttribute('aria-pressed','true')
      await select(recipient.getByRole('button',{name:'Add emoji'}))
      await expect(recipient.getByRole('button',{name:'Default skin tone'})).toHaveAttribute('aria-pressed','true')
      await recipient.close()
      await page.keyboard.press('Escape')
      await expect(picker).toHaveCount(0)
      await page.reload()
      await expect(chips).toContainText('2')
      if (!mobile) await input.hover()
      await expect(message.getByRole('button',{name:'Reply',exact:true})).toHaveCSS('opacity','0')
      const another = message.getByRole('button',{name:'Add another reaction'})
      await expect(another).toHaveCSS('opacity','1')
      await expect(chips.locator('span').first()).toHaveCSS('font-size',mobile ? '14px' : '16px')
      await expect(chips.locator('.reaction-count')).toHaveCSS('font-size',mobile ? '11px' : '12px')
      await expect(chips).toHaveCSS('border-top-left-radius',mobile ? '14px 18px' : '14px')
      await expect(another.locator('svg')).toHaveCSS('width','18px')
      for (const control of [chips,another]) {
        const heights = await control.evaluate(el => [el.clientHeight, Math.round(el.getBoundingClientRect().height)])
        expect(heights).toEqual([36,mobile ? 44 : 36])
        if (mobile) await expect(control).toHaveCSS('background-clip','padding-box')
      }
      await expect(chips).toHaveCSS('box-shadow','none')
      if (mobile) await expect(chips).toHaveCSS('border-top-color','rgba(0, 0, 0, 0)')
      else await expect(chips).toHaveCSS('border-top-width','0px')
      const initial = await chips.evaluate(el => {
        const {backgroundColor,boxShadow} = getComputedStyle(el)
        return {backgroundColor,boxShadow}
      })
      const tooltip = page.getByRole('tooltip')
      const hold = {pointerType:'touch',pointerId:2,isPrimary:true,clientX:20,clientY:22}
      if (mobile) await chips.dispatchEvent('pointerdown',hold)
      else await chips.hover()
      await expect(tooltip).toContainText('Alex Morgan')
      await expect(tooltip).toContainText('Kevin McCarthy')
      await expect(chips).toHaveCSS('background-color',initial.backgroundColor)
      await expect(chips).not.toHaveCSS('box-shadow',initial.boxShadow)
      await expect(chips).toHaveCSS('box-shadow',/0px 0px 0px 1px/)
      await expect(message).toHaveAttribute('data-selected','false')
      if (mobile) {
        await chips.dispatchEvent('pointerup',hold)
        await chips.dispatchEvent('click',{detail:1})
        await expect(chips).toContainText('2')
        await select(input)
      } else await input.hover()
      await expect(tooltip).toHaveCount(0)
      // The transparent edge of the smaller mobile reaction still accepts taps.
      if (mobile) await chips.tap({position:{x:22,y:2}})
      else await chips.click()
      await expect(chips).toHaveAttribute('aria-pressed','false')
      await expect(chips).toContainText('1')
      await select(page.getByRole('button',{name:'Add emoji'}))
      await expect(picker.getByRole('button',{name:'Medium skin tone',exact:true})).toHaveAttribute('aria-pressed','true')
      await expect(picker.locator('.emoji-count')).toHaveCount(0)
      await select(cells.first())
      await expect(picker).toHaveCount(0)
      await expect(input).toBeFocused()
    })

    test('disabling automatic conversion keeps explicit completion available', async ({page}) => {
      await page.addInitScript(() => localStorage.setItem('codename.relay.emoji.ops','off'))
      await page.goto('./dashboard.html#relay/with/admin')
      const chat = page.getByRole('textbox', {name:'Message Kevin McCarthy'})
      await chat.fill('Try :wave:')
      await expect(chat).toHaveValue('Try :wave:')
      await chat.pressSequentially(':skin-tone-4')
      await expect(page.getByRole('listbox',{name:'Emoji suggestions'})).toBeVisible()
      await chat.press('Tab')
      await expect(chat).toHaveValue('Try 👋🏽')
      await chat.fill('Keep :smile:')
      await expect(chat).toHaveValue('Keep :smile:')
    })

    test('read-only conversations allow inspecting people without changing reactions', async ({page}) => {
      const seed = createSeed()
      delete seed.grants.finance
      seed.notifications = [{kind:'chat', id:'archived', senderId:'finance', userId:'ops', read:true,
        message:'Delivery on Friday', createdAt:new Date().toISOString(), reactions:{'😁':['finance','ops']}}]
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), seed)
      await page.goto('./dashboard.html#relay/with/finance')
      const chip = page.locator('.reaction-chip')
      await expect(chip).toBeDisabled()
      await expect(page.getByRole('button',{name:'Add reaction'})).toHaveCount(0)
      const pointer = {pointerType:'touch', pointerId:1, isPrimary:true}
      if (mobile) await chip.dispatchEvent('pointerdown', pointer)
      else await chip.hover()
      const tooltip = page.getByRole('tooltip')
      await expect(tooltip).toContainText('Kyle McCarthy')
      await expect(tooltip).toContainText('Alex Morgan')
      if (mobile) await chip.dispatchEvent('pointerup', pointer)
      await chip.press('Enter')
      await expect(chip).toHaveCSS('outline-offset','-2px')
      await expect(chip).toHaveText('😁2')
      await expect(page.locator('.thread-entry [role=alert]')).toHaveCount(0)
    })

    test('adding the first reaction to the last message reveals the row after closing the picker', async ({page}) => {
      const seed = createSeed()
      for (let i = 0; i < 24; i++) seed.notifications.unshift({id:'line'+i, kind:'chat', userId:'ops', senderId:'admin',
        message:'Delivery '+i, read:true, createdAt:new Date(Date.now() - (24-i)*1000).toISOString()})
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const row = page.locator('.thread-entry').last()
      await expect(row).toBeInViewport({ratio:0.95})
      if (mobile) await select(row.locator('p'))
      else await row.hover()
      await select(row.getByRole('button',{name:'Add reaction'}))
      const cell = page.locator('.emoji-grid button').first()
      await expect(cell).toBeVisible()
      const before = await cell.boundingBox()
      await select(cell)
      await expect(cell).toHaveAttribute('aria-pressed','true')
      await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
      expect(await cell.boundingBox()).toEqual(before)
      await page.keyboard.press('Escape')
      await expect(row.locator('.reaction-chip')).toBeInViewport({ratio:0.99})
      await expect(row.locator('.thread-reply')).toBeInViewport({ratio:0.99})
    })
  })
}
