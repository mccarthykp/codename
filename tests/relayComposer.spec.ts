import { expect, test, type Locator } from '@playwright/test'
import { createSeed } from '../apps/web/src/core/seed'

const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const sample = {name:'specification.csv', mimeType:'text/csv', buffer:Buffer.from('private-file-data')}

for (const mobile of [false, true]) {
  test.describe('Relay attachments on ' + (mobile ? 'mobile' : 'desktop'), () => {
    test.use({
      hasTouch:mobile,
      viewport:mobile ? {width:320, height:640} : {width:1260, height:760},
      colorScheme:mobile ? 'light' : 'dark',
    })

    const press = (control: Locator) => mobile ? control.tap() : control.click()

    test('picks, pastes, previews, removes and delivers files to the other participant', async ({page, context}) => {
      await page.goto('./dashboard.html#relay')
      await press(page.locator('.message-contact').filter({hasText:'Kevin McCarthy'}))
      const form = page.locator('.relay-composer')
      const input = form.getByRole('textbox')
      const send = form.getByRole('button', {name:'Send message'})
      await input.fill('Review this')
      const picker = form.locator('input[type=file]')
      await picker.setInputFiles({...sample, name:'image\u202egnp.exe'})
      await expect(form.getByRole('alert')).toContainText('Rename the attachment')
      await expect(form.locator('.draft-file')).toHaveCount(0)
      await expect(input).toHaveValue('Review this')
      await picker.setInputFiles([sample, {...sample, name:'remove.csv'}])
      await expect(form.getByRole('alert')).toHaveCount(0)
      await press(form.getByRole('button', {name:'Remove remove.csv'}))
      await input.evaluate((field, image) => {
        const data = new DataTransfer()
        data.setData('text/plain','do not paste the path')
        data.items.add(new File([Uint8Array.from(atob(image), c => c.charCodeAt(0))], 'drawing.png', {type:'image/png'}))
        const event = new Event('paste', {bubbles:true, cancelable:true})
        Object.defineProperty(event,'clipboardData',{value:data})
        field.dispatchEvent(event)
      }, image)
      await expect(input).toHaveValue('Review this')
      await press(form.getByRole('button', {name:'Preview drawing.png'}))
      await expect(page.getByRole('dialog').getByRole('img', {name:'drawing.png'})).toBeVisible()
      await press(page.getByRole('button', {name:'Close dialog'}))
      await expect(page.getByRole('dialog')).toHaveCount(0)
      if (!mobile) {
        await page.locator('.thread-log').drop({files:{...sample, name:'dropped.csv'}})
        await expect(form.getByRole('button', {name:'Remove dropped.csv'})).toBeVisible()
      }
      await press(page.getByRole('button', {name:'Back to Relay'}))
      await press(page.locator('.message-contact').filter({hasText:'Kevin McCarthy'}))
      await expect(input).toHaveValue('Review this')
      await expect(form.locator('.draft-file')).toHaveCount(mobile ? 2 : 3)
      await expect(form.getByRole('button', {name:'Preview drawing.png'})).toBeVisible()
      await expect(send).toBeInViewport()
      await press(send)
      await expect(input).toHaveValue('')
      await expect(send).toBeDisabled()
      await expect(page.getByRole('log').getByRole('button', {name:'Preview drawing.png'})).toBeVisible()
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/specification\.csv|private-file-data|drawing\.png/)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)

      const recipient = await context.newPage()
      await recipient.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
      await recipient.goto('./dashboard.html#relay')
      await press(recipient.locator('.message-contact').filter({hasText:'Alex Morgan'}))
      const attachments = recipient.getByRole('group', {name:'Message attachments'})
      await press(attachments.getByRole('button', {name:'Preview drawing.png'}))
      await expect(recipient.getByRole('dialog').getByRole('img', {name:'drawing.png'})).toBeVisible()
      await press(recipient.getByRole('button', {name:'Close dialog'}))
      await expect(recipient.getByRole('dialog')).toHaveCount(0)
      const saved = recipient.waitForEvent('download')
      await press(attachments.getByRole('button', {name:'Download specification.csv'}))
      const download = await saved
      expect(download.suggestedFilename()).toBe(sample.name)
      const data = []
      for await (const chunk of await download.createReadStream()) data.push(chunk)
      expect(Buffer.concat(data)).toEqual(sample.buffer)
      await recipient.close()
    })

    test('shows a live draft in place of the last message until sent or cleared', async ({page}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const field = page.getByRole('form', {name:'Chat input'}).getByRole('textbox')
      const send = page.getByRole('button', {name:'Send message'})
      const back = page.getByRole('button', {name:'Back to Relay'})
      const row = page.locator('.message-contact').filter({hasText:'Kevin McCarthy'})
      const preview = row.locator('.contact-snippet')
      await field.fill('Confirmed')
      await press(send)
      await expect(preview).toHaveText('You: Confirmed')
      const long = 'Following up\non the ' + 'materials order '.repeat(12)
      await field.fill(long)
      await expect(preview).toHaveText('Draft ' + long)
      if (mobile) await press(back)
      await expect(row.locator('.draft-label')).toBeVisible()
      await expect(row.locator('.draft-label')).toHaveText('Draft')
      expect(await preview.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
      await page.reload()
      await expect(preview).toHaveText('Draft ' + long)
      if (mobile) await press(row)
      await field.clear()
      await expect(preview).toHaveText('You: Confirmed')
      await field.fill('On schedule')
      await expect(preview).toHaveText('Draft On schedule')
      await press(send)
      if (mobile) await press(back)
      await expect(preview).toHaveText('You: On schedule')
      await expect(row.locator('.draft-label')).toHaveCount(0)
    })

    test('a second Relay tab sees draft updates and never reopens a sent draft', async ({page,context}) => {
      const list = await context.newPage()
      await list.goto('./dashboard.html#relay')
      const contact = list.locator('.message-contact').filter({hasText:'Kevin McCarthy'})
      const preview = contact.locator('.contact-snippet')
      await expect(contact).toBeVisible()
      await page.goto('./dashboard.html#relay/with/admin')
      const input = page.getByRole('form', {name:'Chat input'}).getByRole('textbox')
      await input.fill('Double check delivery')
      await expect(preview).toHaveText('Draft Double check delivery')
      await input.clear()
      await expect(contact.locator('.draft-label')).toHaveCount(0)
      await input.fill('Ready for inspection')
      await expect(preview).toHaveText('Draft Ready for inspection')
      await press(page.getByRole('button',{name:'Send message'}))
      await expect(preview).toHaveText('You: Ready for inspection')
      await press(contact)
      await expect(list.locator('.relay-composer textarea')).toHaveValue('')
      await list.close()
    })

    test('restores primary drafts independently by account and contact across reloads', async ({page, context}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const form = page.getByRole('form', {name:'Chat input'})
      const input = form.getByRole('textbox')
      const note = '  Confirm delivery\nwith the supplier 👍'
      await input.fill(note)
      await form.locator('input[type=file]').setInputFiles(sample)
      await expect(form.locator('.draft-file')).toHaveCount(1)
      await press(page.getByRole('button',{name:'Back to Relay'}))
      await press(page.locator('.message-contact').filter({hasText:'Kyle McCarthy'}))
      await expect(input).toHaveValue('')
      await input.fill('Waiting for finance')
      // Refresh immediately, before an idle autosave can run.
      await page.reload()
      await expect(input).toHaveValue('Waiting for finance')
      await input.clear()
      await page.reload()
      await expect(input).toHaveValue('')

      const finance = await context.newPage()
      await finance.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','finance'))
      await finance.goto('./dashboard.html#relay/with/admin')
      const other = finance.locator('.relay-composer textarea')
      await expect(other).toHaveValue('')
      await expect(finance.locator('.draft-label')).toHaveCount(0)
      await expect(finance.locator('.draft-file')).toHaveCount(0)
      await other.fill('Finance only')
      await finance.reload()
      await expect(other).toHaveValue('Finance only')

      await page.goto('./dashboard.html#relay/with/admin')
      await expect(input).toHaveValue(note)
      await expect(form.getByRole('button',{name:'Remove specification.csv'})).toBeVisible()
      await press(form.getByRole('button',{name:'Send message'}))
      await expect(input).toHaveValue('')
      await page.reload()
      await expect(input).toHaveValue('')
      await expect(form.locator('.draft-file')).toHaveCount(0)
      await expect(page.getByRole('log').getByRole('button', {name:'Download specification.csv'})).toBeVisible()
      await finance.reload()
      await expect(other).toHaveValue('Finance only')
      await finance.close()
    })

    test('leaving a reply discards its text and files and restores the main draft', async ({page}) => {
      await page.goto('./dashboard.html#relay')
      await press(page.locator('.message-contact').filter({hasText:'Kevin McCarthy'}))
      const main = page.getByRole('form', {name:'Chat input'})
      await main.getByRole('textbox').fill('Material receipt')
      await press(main.getByRole('button', {name:'Send message'}))
      await expect(main.getByRole('textbox')).toHaveValue('')
      await main.getByRole('textbox').fill('Unrelated note')
      const toggle = page.getByRole('button', {name:'Material receipt', exact:true})
      await press(toggle)
      const reply = page.getByRole('form', {name:'Thread reply'})
      await expect(page.locator('.reply-target span')).toHaveText('Reply to Alex Morgan')
      const writer = reply.getByRole('textbox')
      await writer.fill('Attached receipt')
      await expect(page.locator('.message-contact[aria-current=true] .contact-snippet')).toHaveText('Draft Unrelated note')
      if (mobile) await reply.locator('input[type=file]').setInputFiles(sample)
      else await writer.drop({files:sample})
      await expect(reply.locator('.draft-file')).toHaveCount(1)
      await expect(main).toHaveCount(0)
      await press(toggle)
      await expect(main.locator('.draft-file')).toHaveCount(0)
      await expect(main.getByRole('textbox')).toHaveValue('Unrelated note')
      await press(toggle)
      await expect(writer).toHaveValue('')
      await expect(reply.locator('.draft-file')).toHaveCount(0)
      await expect(reply.getByRole('button', {name:'Send reply'})).toBeDisabled()
      await writer.fill('Attached receipt')
      await reply.locator('input[type=file]').setInputFiles(sample)
      await press(reply.getByRole('button', {name:'Send reply'}))
      await expect(page.locator('.inline-replies .thread-entry p')).toHaveText('Attached receipt')
      await expect(page.getByRole('button', {name:'Download specification.csv'})).toBeVisible()
      await expect(writer).toHaveValue('')
      await expect(writer).not.toBeFocused()
      await press(page.getByRole('button', {name:'Cancel reply'}))
      await expect(main.getByRole('textbox')).toHaveValue('Unrelated note')
      await page.reload()
      await expect(main.getByRole('textbox')).toHaveValue('Unrelated note')
      await press(page.locator('.reply-summary'))
      await expect(page.locator('.inline-replies .thread-entry p')).toHaveText('Attached receipt')
      await writer.fill('This reply is temporary')
      await reply.locator('input[type=file]').setInputFiles(sample)
      await page.reload()
      await expect(writer).toHaveValue('')
      await expect(reply.locator('.draft-file')).toHaveCount(0)
      await press(page.getByRole('button',{name:'Cancel reply'}))
      await expect(main.getByRole('textbox')).toHaveValue('Unrelated note')
    })

    test('sending clears focus and keeps repeated replies and reactions on one parent thread', async ({page}) => {
      if (mobile) await page.clock.install()
      await page.goto('./dashboard.html#relay/with/admin')
      const input = page.locator('.relay-composer textarea')
      const expectCleared = async () => {
        await expect(input).toHaveValue('')
        await expect(input).not.toBeFocused()
        await expect(input).not.toHaveAttribute('data-caret')
      }
      for (const text of ['First order','Second order']) {
        // Firefox can deliver fill() as an IME commit. Exercise ordinary
        // typing here so Enter represents a send, not a composition key.
        await input.pressSequentially(text)
        if (text === 'First order') await input.press('Enter')
        else await press(page.getByRole('button',{name:'Send message'}))
        await expectCleared()
      }
      const parent = page.locator('.thread-item').first()
      const other = page.getByText('Second order',{exact:true})
      await press(parent.locator('p'))
      await expect(input).toBeFocused()
      await expect(parent.locator('.thread-entry').first()).toHaveAttribute('data-selected','true')
      await expect(page.locator('.thread > .relay-composer')).toHaveCount(1)
      for (const text of ['Confirmed','Received']) {
        await input.fill(text)
        await press(page.getByRole('button',{name:'Send reply'}))
        await expectCleared()
        await expect(parent.locator('.thread-entry').first()).toHaveAttribute('data-selected','true')
      }
      const count = parent.getByRole('button',{name:'2 replies'})
      await expect(count).toHaveAttribute('aria-expanded','true')
      await expect(count.locator('.avatar')).toHaveCount(0)
      await expect(count.locator('.reply-count')).toHaveText('2 replies')
      const children = parent.locator('.inline-replies .thread-entry')
      await expect(children).toHaveCount(2)
      if (mobile) {
        await expect(other).toBeHidden()
        expect((await children.first().boundingBox())!.width).toBeCloseTo((await parent.boundingBox())!.width)
      } else await expect(other).toBeVisible()
      await expect(children.getByRole('button',{name:'Reply',exact:true})).toHaveCount(0)
      await expect(children.locator('p[role=button], p[tabindex], p[aria-pressed]')).toHaveCount(0)
      await input.pressSequentially('Final update')
      const hold = {pointerType:'touch',pointerId:1,isPrimary:true}
      if (mobile) {
        const body = children.first().locator('p')
        await body.dispatchEvent('pointerdown',hold)
        await page.clock.fastForward(500)
        await body.dispatchEvent('pointerup',hold)
        await expect(input).toHaveValue('Final update')
      }
      await press(children.first().locator('p'))
      await press(children.last().locator('.entry-meta time'))
      await expect(input).toHaveValue('Final update')
      await expect(parent.locator('.thread-entry[data-selected=true] p')).toHaveText('First order')
      const add = children.first().getByRole('button',{name:'Add reaction'})
      if (!mobile) await children.first().hover()
      await expect(add).toHaveCSS('opacity','1')
      await press(add)
      await press(page.locator('.emoji-grid button').first())
      await expect(children.first().locator('.reaction-chip')).toHaveCount(1)
      await expect(parent.locator('.reaction-chip')).toHaveCount(1)
      await page.keyboard.press('Escape')
      await expect(input).toHaveValue('Final update')
      await input.press('Enter')
      await expect(children.locator('p')).toHaveText(['Confirmed','Received','Final update'])
      await expect(parent.locator('.thread-entry[data-selected=true] p')).toHaveText('First order')
      await expectCleared()
      await press(page.getByRole('button',{name:mobile ? 'Back to conversation' : '3 replies'}))
      await expect(other).toBeVisible()
      await expect(children).toHaveCount(0)
      await press(page.getByRole('button',{name:'3 replies'}))
      await expect(children).toHaveCount(3)
      const reaction = children.first().locator('.reaction-chip')
      if (!mobile) await input.hover()
      await expect(reaction).toHaveAttribute('aria-pressed','true')
      await expect(reaction).toHaveAccessibleDescription('You')
      await expect(reaction).toHaveCSS('box-shadow',mobile ? /rgb\(114, 114, 119\)/ : /rgb\(153, 153, 161\)/)
      if (mobile) await reaction.dispatchEvent('pointerdown',hold)
      else await reaction.hover()
      await expect(page.getByRole('tooltip')).toHaveText('You')
      await expect(reaction).toHaveCSS('box-shadow',mobile ? /rgb\(0, 0, 0\)/ : /rgb\(255, 255, 255\)/)
      if (mobile) await reaction.dispatchEvent('pointerup',hold)
    })

    test('an open conversation rolls its day label over at local midnight', async ({page}) => {
      const before = await page.evaluate(() => new Date(2026,11,31,23,59,35).getTime())
      await page.clock.install({time:new Date(before)})
      const seed = createSeed()
      seed.notifications = ['One','Two'].map((message,i) => ({
        id:'msg'+i,kind:'chat',senderId:'admin',userId:'ops',read:true,message,
        createdAt:new Date(before - i * 1000).toISOString(),
      }))
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data)),seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const days = page.locator('.thread-day')
      await expect(days).toHaveText(['Today'])
      const times = page.locator('.entry-time span:last-of-type')
      const dates = page.locator('.message-date')
      await expect(dates).toHaveText(['Today at','Today at'])
      const clocks = await times.allTextContents()
      expect(clocks).toHaveLength(2)
      await page.clock.fastForward(27000)
      await expect(days).toHaveText(['Yesterday'])
      await expect(times).toHaveText(clocks)
      await expect(dates).toHaveText(['Yesterday at','Yesterday at'])
      await page.locator('.relay-composer textarea').fill('Three')
      await press(page.getByRole('button',{name:'Send message'}))
      await expect(days).toHaveText(['Yesterday','Today'])
    })

    test('full-width message rows group days and show a rotating caret beside the latest reply time', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      const now = await page.evaluate(() => new Date(2026, 11, 18, 15).getTime())
      await page.clock.setFixedTime(new Date(now))
      const seed = createSeed()
      const stamp = (minutes:number) => new Date(now - minutes * 60000).toISOString()
      const base = {kind:'chat' as const, userId:'ops', senderId:'admin', read:true}
      seed.notifications = [
        {...base, id:'parent', message:'Can you confirm these dates? This is a longer message to check the alignment.', createdAt:stamp(1500)},
        ...[120,60,35,20].map((age,i) => ({...base, id:'r'+i, message:'Reply '+i, replyTo:'parent',
          ...(i % 2 ? {senderId:'ops',userId:'admin'} : {}), createdAt:stamp(age)})),
        {...base, id:'recent', message:'Ready', createdAt:stamp(3)},
      ].reverse()
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data)),seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const rows = page.locator('.thread-entry')
      const row = rows.first()
      const summary = row.getByRole('button',{name:'4 replies'})
      const faces = summary.locator('.avatar')
      await expect(summary).toBeVisible()
      const time = row.locator('.entry-meta time')
      await expect(time).toHaveText(/^Yesterday at 2:00\s*PM$/i)
      await expect(time).toHaveAttribute('datetime',stamp(1500))
      const prefix = time.locator('.message-date')
      const clock = time.locator('span').last()
      await page.getByRole('log').evaluate(node => node.scrollTop = 0)
      await expect(prefix).toHaveCSS('opacity','0')
      await page.evaluate(() => document.fonts.ready)
      const rest = (await clock.boundingBox())!
      const checkTime = async () => {
        await expect(prefix).toHaveCSS('opacity','1')
        // Opening replies scrolls the parent on mobile. Measure both spans in the same frame.
        const [label, stamp] = await time.locator('span').evaluateAll(spans =>
          spans.map(span => span.getBoundingClientRect().toJSON()))
        if (!mobile) expect(stamp.x).toBeGreaterThan(rest.x)
        expect(label.x + label.width).toBeCloseTo(stamp.x,0)
        expect(label.y).toBeCloseTo(stamp.y,0)
      }
      await expect(page.locator('.relay-composer .lucide-paperclip')).toBeVisible()
      await expect(rows.last().locator('.message-date')).toHaveText('Today at')
      await expect(summary.locator('time')).toHaveAttribute('datetime',stamp(20))
      await expect(summary.locator('time')).toHaveText(/^Today at 2:40\s*PM$/i)
      await expect(summary.locator('.reply-latest')).toHaveText(/^Last reply Today at 2:40\s*PM$/i)
      await expect(summary).toHaveAccessibleDescription(/^Last reply Today at 2:40\s*PM$/i)
      await expect(faces).toHaveCount(0)
      await expect(page.locator('.thread-day')).toHaveText(['Yesterday','Today'])
      await expect(summary).toHaveAttribute('aria-expanded','false')
      await expect(row.locator('.entry-stamp .icon-button')).toHaveCount(2)
      await expect(row.locator('.entry-actions')).toHaveCount(0)
      await expect(summary.locator('[data-presence]')).toHaveCount(0)
      await expect(summary.locator('svg')).toHaveCSS('transform','none')
      if (!mobile) await page.locator('.relay-composer textarea').hover()
      await expect(row.locator('.reaction-trigger')).toHaveCSS('opacity','0')
      await expect(summary.locator('.reply-count')).toHaveCSS('color',mobile ? 'rgb(20, 92, 204)' : 'rgb(145, 190, 255)')
      const geometry = await row.evaluate(node => {
        const viewport = node.closest('.thread-log')!
        const box = node.getBoundingClientRect()
        const meta = node.querySelector('.entry-meta')!.getBoundingClientRect()
        const avatar = node.querySelector('.entry-face .avatar')!.getBoundingClientRect()
        const body = node.querySelector('p')!
        const text = body.getBoundingClientRect()
        const summary = node.querySelector('.reply-summary')!.getBoundingClientRect()
        return {edge:box.left - viewport.getBoundingClientRect().left, extra:box.width - viewport.clientWidth,
          top:box.top-viewport.querySelector('.thread-day')!.getBoundingClientRect().bottom, bottomPadding:getComputedStyle(viewport).paddingBottom,
          avatarTop:avatar.top-meta.top, padding:meta.top-box.top,
          smaller:parseFloat(getComputedStyle(body).fontSize) < parseFloat(getComputedStyle(node).fontSize),
          rowGap:summary.top-text.bottom,
          initials:node.querySelector('.entry-face .avatar > span')!.getBoundingClientRect().height,
          authorGap:meta.left-avatar.right}
      })
      expect(geometry.edge).toBeCloseTo(0)
      expect(Math.abs(geometry.extra)).toBeLessThan(1)
      expect(geometry.top).toBeCloseTo(0)
      expect(geometry.bottomPadding).toBe('0px')
      expect(geometry.padding).toBeGreaterThan(0)
      expect(geometry.avatarTop).toBeGreaterThanOrEqual(0)
      expect(geometry.avatarTop).toBeLessThan(7)
      expect(geometry.smaller).toBe(true)
      // Firefox subtracts fractional edges with a small floating-point error.
      expect(geometry.rowGap).toBeGreaterThanOrEqual(-0.001)
      await expect(row).toHaveCSS('cursor','default')
      await expect(row.locator('.reaction-trigger')).toHaveCSS('cursor','default')
      expect(geometry.initials).toBeLessThan(17)
      expect(geometry.authorGap).toBeGreaterThan(0)
      await expect(row).toHaveCSS('border-radius','0px')
      if (!mobile) {
        await row.hover()
        await expect(row.getByRole('button',{name:'Reply', exact:true})).toHaveCSS('opacity','1')
        await expect(prefix).toHaveCSS('opacity','0')
        await expect(row).toHaveCSS('background-color','rgb(24, 24, 26)')
        await summary.hover()
        await expect(summary).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
      }
      await press(summary)
      await expect(summary).toHaveAttribute('aria-expanded','true')
      await expect(row).toHaveAttribute('data-selected','true')
      await checkTime()
      await expect(summary.locator('svg')).toHaveCSS('transform','matrix(0, 1, -1, 0, 0, 0)')
      await expect(page.locator('.inline-replies .thread-day')).toHaveCount(0)
      await expect(page.locator('.thread-day')).toHaveText(mobile ? [] : ['Yesterday','Today'])
      await expect(summary.locator('.reply-latest')).toBeHidden()
      await expect(summary).toHaveAccessibleDescription('')
      await expect(summary.locator('.reply-count')).toBeVisible()
      await expect(row).toHaveCSS('background-color',mobile ? 'rgb(222, 223, 226)' : 'rgb(39, 39, 42)')
      const children = page.locator('.inline-replies .thread-entry')
      await expect(children).toHaveCount(4)
      await expect(children.last().locator('time')).toHaveText(/^Today at 2:40\s*PM$/i)
      await expect(children.first().locator('time')).toHaveAttribute('datetime',stamp(120))
      const icons = await children.last().locator('.entry-controls > button').evaluateAll(items => items.map(n => n.getAttribute('aria-label')))
      expect(icons).toEqual(['Add reaction','Message actions'])
    })

    if (!mobile) test('narrow pointer layouts keep the time clear of all three outgoing actions', async ({page}) => {
      await page.setViewportSize({width:320,height:640})
      const [now,createdAt] = await page.evaluate(() => [18,17].map(day => new Date(2026,11,day,10,45).toISOString()))
      await page.clock.setFixedTime(new Date(now))
      const seed = createSeed()
      seed.notifications = [{kind:'chat',id:'outgoing',senderId:'ops',userId:'admin',read:true,createdAt,message:'Confirm delivery'}]
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data)),seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const row = page.locator('.thread-entry')
      await row.hover()
      const time = row.locator('.entry-stamp time')
      const actions = row.locator('.entry-controls')
      await expect(time).toHaveText(/^Yesterday at 10:45\s*AM$/i)
      await expect(actions.locator('button')).toHaveCount(3)
      await expect(actions.locator('button').first()).toHaveCSS('opacity','1')
      await expect(time.locator('.message-date')).toHaveCSS('opacity','0')
      await page.evaluate(() => document.fonts.ready)
      const box = (await time.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual((await actions.boundingBox())!.x)
      await row.locator('p').click()
      await expect(time.locator('.message-date')).toHaveCSS('opacity','1')
      const selected = (await time.boundingBox())!
      const controls = (await actions.boundingBox())!
      expect(selected.y).toBeGreaterThanOrEqual(controls.y + controls.height - 1)
    })

    test('repeat presses on the same message toggle the reply bar with a single caret', async ({page}) => {
      const seed = createSeed()
      seed.notifications.push({id:'parent', kind:'chat', userId:'ops', senderId:'admin', read:true,
        createdAt:new Date().toISOString(), message:'Confirm order'})
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const message = page.locator('.thread-entry p')
      const field = page.locator('.relay-composer textarea')
      const preview = page.locator('.reply-target')
      await expect(field).toHaveAttribute('placeholder','Message...')
      await field.fill('Main draft')
      await page.evaluate(() => document.fonts.ready)
      const bounds = (await message.boundingBox())!
      const x = bounds.x + 15, y = bounds.y + 8
      if (!mobile) await page.mouse.move(x,y)
      for (let i = 1; i <= 4; i++) {
        // Mobile follows the top of the composer as the reply bar opens.
        // Desktop keeps the message at the original pointer coordinates.
        if (mobile) await message.tap()
        else {
          await page.mouse.down({clickCount:i})
          await page.mouse.up({clickCount:i})
        }
        await expect(message).toHaveAttribute('aria-pressed',String(i % 2 === 1))
        if (mobile && i % 2 === 0) await expect(field).not.toBeFocused()
        else await expect(field).toBeFocused()
        await expect(field).toHaveValue(i % 2 ? '' : 'Main draft')
        if (i === 3) {
          await expect(preview.locator('span')).toHaveText('Reply to Kevin McCarthy')
          await expect(preview.locator('svg').first()).toBeVisible()
          await expect(preview).toHaveCSS('border-top-left-radius','8px')
          await expect(preview).toHaveCSS('border-top-right-radius','8px')
          await expect(preview).toHaveCSS('border-bottom-left-radius','0px')
          await expect(field).toHaveAttribute('placeholder','Message...')
          await expect.poll(() => preview.evaluate(node => {
            const bar = node.getBoundingClientRect()
            const card = node.closest('.relay-composer')!.querySelector('.composer-card')!.getBoundingClientRect()
            const close = node.querySelector('button')!.getBoundingClientRect()
            return bar.left > card.left && bar.right < card.right && Math.abs(bar.bottom - card.top) < 1 &&
              close.bottom < bar.bottom && close.top > bar.top
          })).toBe(true)
        }
      }
      await expect(preview).toHaveCount(0)
      await press(message)
      await field.fill('Reply draft')
      await press(page.getByRole('button',{name:'Cancel reply'}))
      await expect(message).toHaveAttribute('aria-pressed','false')
      await expect(field).toHaveValue('Main draft')
      if (mobile) {
        await expect(field).not.toBeFocused()
        await expect(field).not.toHaveAttribute('data-caret')
      } else await expect(field).toBeFocused()
      await press(message)
      await expect(field).toHaveValue('')
      await expect(field).toBeFocused()
      const carets = await field.evaluate(node => ({
        overlay:node.hasAttribute('data-caret'),
        native:getComputedStyle(node).caretColor !== 'rgba(0, 0, 0, 0)',
      }))
      expect(carets.overlay).not.toBe(carets.native)
    })

    test('the last message reveals its first reply and preserves the conversation on Back', async ({page}) => {
      const seed = createSeed()
      for (let i=0; i<40; i++) seed.notifications.unshift({id:'chat-' + i, userId:'ops', senderId:'admin',
        kind:'chat', read:true, message:'Delivery ' + i, createdAt:new Date(Date.now() - (40-i)*1000).toISOString()})
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), seed)
      await page.goto('./dashboard.html#relay/with/admin')
      const parent = page.locator('.thread-item').last()
      const first = parent.locator('.inline-replies .thread-entry').first()
      const log = page.locator('.thread-log')
      await expect(parent).toBeInViewport()
      await press(parent.locator('p'))
      const input = page.locator('.relay-composer textarea')
      await input.pressSequentially('Confirmed')
      await input.press('Enter')
      await expect(first).toBeInViewport({ratio:0.95})
      await press(page.getByRole('button',{name:'Cancel reply'}))
      await expect(first).toHaveCount(0)
      const position = await log.evaluate(node => node.scrollTop)
      await press(parent.getByRole('button',{name:'1 reply'}))
      await expect(first).toBeInViewport({ratio:0.95})
      if (mobile) {
        await press(page.getByRole('button',{name:'Back to conversation'}))
        await expect.poll(() => log.evaluate(node => node.scrollTop)).toBeCloseTo(position,0)
      }
    })

    test('bounds file-only sends and recovers from failed message saves', async ({page}) => {
      await page.goto('./dashboard.html#relay')
      await press(page.locator('.message-contact').filter({hasText:'Kevin McCarthy'}))
      const form = page.locator('.relay-composer')
      const send = form.getByRole('button', {name:'Send message'})
      const pick = form.locator('input[type=file]')
      await pick.setInputFiles(Array.from({length:9}, () => sample))
      await expect(form.getByRole('alert')).toContainText('Attach up to 8 files')
      await expect(send).toBeDisabled()
      await pick.setInputFiles({name:'untrusted.svg', mimeType:'image/svg+xml', buffer:Buffer.from('<svg/>')})
      await expect(form.locator('img')).toHaveCount(0)
      await page.evaluate(() => {
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
          if (key === 'forgeworks.procurement.v1') {
            Storage.prototype.setItem = set
            throw new Error('Message was not saved')
          }
          set.call(this, key, value)
        }
      })
      await press(send)
      await expect(form.getByRole('alert')).toHaveText('Message was not saved')
      await expect(page.locator('.message-contact[aria-current=true] .contact-snippet')).toHaveText('Draft Attachment')
      const count = () => page.evaluate(() => new Promise<number>((resolve, reject) => {
        const request = indexedDB.open('codename.relay.files')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const count = db.transaction('files').objectStore('files').count()
          count.onsuccess = () => { db.close(); resolve(count.result) }
          count.onerror = () => reject(count.error)
        }
      }))
      expect(await count()).toBe(0)
      await page.reload()
      await expect(form.getByRole('button',{name:'Remove untrusted.svg'})).toBeVisible()
      await press(send)
      await expect(page.getByRole('log').getByRole('button', {name:'Download untrusted.svg'})).toBeVisible()
      await expect(send).toBeDisabled()
      expect(await count()).toBe(1)
    })

    test('reads attachments when hidden and visible positions arrive together', async ({page}) => {
      // An opening thread can enter the viewport before the first callback.
      // Reproduce that delivery even on machines that render every frame.
      await page.addInitScript(() => {
        window.IntersectionObserver = class extends IntersectionObserver {
          constructor(callback:IntersectionObserverCallback, options?:IntersectionObserverInit) {
            super((entries, observer) => {
              const first = entries[0]
              if (first.isIntersecting && first.target.matches('.relay-sent-files')) {
                entries.unshift({...first, isIntersecting:false, intersectionRatio:0})
              }
              callback(entries, observer)
            }, options)
          }
        }
      })
      await page.goto('./dashboard.html#relay/with/admin')
      const form = page.locator('.relay-composer')
      await form.locator('input[type=file]').setInputFiles(sample)
      await press(form.getByRole('button', {name:'Send message'}))
      const files = page.getByRole('group', {name:'Message attachments'})
      await expect(files.getByRole('button', {name:'Download specification.csv'})).toBeVisible()
    })
  })
}
