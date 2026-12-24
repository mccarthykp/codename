import { expect, test, type Locator, type Page } from '@playwright/test'
import { createSeed } from '../apps/web/src/core/seed'
import { checkPillPadding } from './pills'
import { characterPositions, searchHits } from './searchHighlights'
import type { Notice } from '../apps/web/src/core/types'

const base = {kind:'chat' as const, userId:'ops', senderId:'admin', read:true}
const own = {...base, userId:'admin', senderId:'ops'}
const groupId = 'group:12345678-1234-1234-1234-123456789012'
const group = {...base,groupId,userId:groupId,participants:['ops','admin','finance'],readBy:['ops']}
const storeKey = 'forgeworks.procurement.v1'

async function open(page:Page, notifications:Notice[], peer = 'admin') {
  const state = createSeed()
  state.accent = 'Blue'
  state.notifications = notifications.reverse()
  await page.addInitScript(({state, key}) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(state))
  }, {state, key:storeKey})
  await page.goto('./dashboard.html#relay/with/' + encodeURIComponent(peer))
  await page.getByRole('log').waitFor()
  await page.evaluate(() => document.fonts.ready)
}

// Deliver one storage change, as another workspace session would.
async function receive(page:Page, messages:Notice[]) {
  await page.evaluate(({key,messages}) => {
    const oldValue = localStorage.getItem(key)!
    const state = JSON.parse(oldValue)
    for (const message of messages) {
      const index = state.notifications.findIndex((item:Notice) => item.id === message.id)
      if (index < 0) state.notifications.unshift(message)
      else state.notifications[index] = message
    }
    const newValue = JSON.stringify(state)
    localStorage.setItem(key,newValue)
    window.dispatchEvent(new StorageEvent('storage',{key, oldValue, newValue, storageArea:localStorage}))
  },{key:storeKey,messages})
}

for (const mobile of [false,true]) {
  test.describe('Relay conversation on ' + (mobile ? 'mobile' : 'desktop'), () => {
    test.use({hasTouch:mobile, viewport:mobile ? {width:360,height:680} : {width:1280,height:780},
      colorScheme:mobile ? 'light' : 'dark'})
    const press = (control:Locator) => mobile ? control.tap() : control.click()

    test('Notifications keep the Relay conversation list in sync with the active pane', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      await open(page,[{...base,id:'message',message:'Review the delivery',createdAt:new Date().toISOString()}])
      const relay = page.locator('.messenger')
      const list = page.locator('.messenger > aside')
      const thread = relay.locator('.thread')
      const bell = page.locator('.bell-button')
      // Use the bell's clock for every effect so a mismatched duration is visible.
      const seek = (fraction:number) => bell.locator('.bell-symbol').evaluate((symbol,fraction) => {
        const duration = Number(symbol.getAnimations()[0]?.effect?.getTiming().duration)
        for (const motion of document.getAnimations()) {
          if (motion.effect?.getTiming().iterations === Infinity) continue
          if (fraction === 1) motion.finish()
          else {
            motion.pause()
            motion.currentTime = duration * fraction
          }
        }
      },fraction)
      await page.addStyleTag({content:'.workspace { --nav-duration-ms:10000; }'})
      await seek(1)

      if (mobile) {
        for (const surface of [thread,list]) {
          if (surface === list) await press(page.getByRole('button',{name:'Back to Relay'}))
          await expect(surface).toBeVisible()
          await bell.tap()
          await expect(page.locator('#main-content .inbox')).toBeVisible()
          await expect(relay).toBeHidden()
          await seek(1)
          await bell.tap()
          await expect(surface).toBeVisible()
          await seek(.5)
          await expect(page.locator('#main-content')).toHaveCSS('opacity','0.5')
          if (surface === list) await expect(page.locator('.mobile-relay-bar')).toHaveCSS('opacity','0.5')
          else await expect(list).toBeHidden()
          expect((await surface.boundingBox())!.width).toBeCloseTo((await relay.boundingBox())!.width,0)
          await seek(1)
          await expect(page.locator('#main-content')).toHaveCSS('opacity','1')
        }
        return
      }

      let width = (await list.boundingBox())!.width
      const checkFrame = async (fraction:number, remaining:number) => {
        await seek(fraction)
        const view = (await relay.boundingBox())!
        const chat = (await thread.boundingBox())!
        expect(chat.x - view.x).toBeCloseTo(width * remaining,0)
        expect(chat.x + chat.width).toBeCloseTo(view.x + view.width,0)
        if (remaining) expect((await list.locator('.contact-list').boundingBox())!.width).toBeCloseTo(width,0)
        await expect(list).toHaveCSS('opacity',String(remaining))
        await expect(page.locator('.inbox-panel')).toHaveCSS('opacity',String(1 - remaining))
      }
      await bell.press('Enter')
      await checkFrame(.5,.5)
      await expect(list).toBeVisible()
      await expect(list).toHaveJSProperty('inert',true)
      await bell.click()
      await checkFrame(0,.5)
      await checkFrame(.5,.75)
      await bell.click()
      await checkFrame(0,.75)
      await checkFrame(1,0)
      await expect(list).toBeHidden()
      await bell.click()
      await checkFrame(.5,.5)
      await checkFrame(1,1)
      // The workspace rail also compacts here. Crossing a list breakpoint
      // must not push the conversation tools beyond the panel edge.
      await page.setViewportSize({width:761,height:740})
      width = (await list.boundingBox())!.width
      await bell.click()
      await checkFrame(.5,.5)
      await bell.click()
      await page.emulateMedia({reducedMotion:'reduce'})
      await expect(list).toHaveCSS('opacity','1')
      await expect(list).toHaveJSProperty('inert',false)
      expect((await list.boundingBox())!.width).toBeCloseTo(width,0)
    })

    test('conversation names and previews sit equally far from the row edges', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      await open(page,[{...base,id:'message',message:'Review the delivery',createdAt:new Date().toISOString()}])
      if (mobile) await press(page.getByRole('button',{name:'Back to Relay'}))
      const rows = page.getByRole('complementary',{name:'Conversations'}).locator('.message-contact')
      await expect(rows.locator('.contact-snippet')).toHaveText(['Review the delivery',''])
      for (const offset of await rows.evaluateAll(items => items.map(item => {
        const row = item.getBoundingClientRect()
        const title = item.querySelector('strong')!.getBoundingClientRect()
        const preview = item.querySelector('.contact-snippet')!.getBoundingClientRect()
        const top = title.top + title.height / 2 - row.top
        const bottom = row.bottom - preview.bottom + preview.height / 2
        return Math.abs(top - bottom)
      }))) expect(offset).toBeLessThan(1)
    })

    test('names, messages and reactions share the sidebar avatar alignment', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      const now = Date.now()
      const reactions = {'👍':['ops']}
      await open(page,[
        {...base,id:'parent',message:'Please confirm',createdAt:new Date(now-60000).toISOString(),reactions},
        {...own,id:'child',replyTo:'parent',message:'Confirmed.\nDelivery is scheduled.',createdAt:new Date(now).toISOString(),reactions},
      ])
      await press(page.getByRole('button',{name:'Back to Relay'}))
      const contact = page.locator('.message-contact').filter({hasText:'Kevin McCarthy'})
      const sidebar = await contact.evaluate(row => {
        const avatar = row.querySelector('.avatar')!.getBoundingClientRect()
        const name = row.querySelector('strong')!.getBoundingClientRect()
        const preview = row.querySelector('.contact-snippet')!.getBoundingClientRect()
        const center = avatar.top + avatar.height / 2
        return {gap:name.left - avatar.right, padding:name.top - row.getBoundingClientRect().top,
          name:name.top + name.height / 2 - center, message:preview.top + preview.height / 2 - center}
      })
      await press(contact)
      if (!mobile) {
        await page.setViewportSize({width:900,height:780})
        await expect(contact).toHaveCSS('column-gap',sidebar.gap + 'px')
      }
      await press(page.getByRole('button',{name:'1 reply'}))
      const entries = page.locator('.thread-entry')
      await expect(entries).toHaveCount(2)
      for (const entry of await entries.all()) {
        const offsets = await entry.evaluate((row,reference) => {
          const avatar = row.querySelector('.avatar')!.getBoundingClientRect()
          const center = avatar.top + avatar.height / 2
          const name = row.querySelector('strong')!.getBoundingClientRect()
          const body = row.querySelector('p')!
          // A narrow reply puts its timestamp on the second line beside the avatar.
          const stamp = row.querySelector('.entry-meta time')!.getBoundingClientRect()
          const secondLine = stamp.top > name.top + name.height / 2 ? stamp.top : body.getBoundingClientRect().top
          const line = parseFloat(getComputedStyle(body).lineHeight)
          const reaction = row.querySelector('.reaction-chip')!.getBoundingClientRect()
          return [name.left,body.getBoundingClientRect().left,reaction.left].map(x => x - avatar.right - reference.gap)
            .concat(name.top - row.getBoundingClientRect().top - reference.padding,
              name.top + name.height / 2 - center - reference.name,
              secondLine + line / 2 - center - reference.message)
        },sidebar)
        for (const offset of offsets) expect(Math.abs(offset)).toBeLessThan(1)
      }
      const chip = entries.first().locator('.reaction-chip')
      await expect(chip).toHaveCSS('column-gap','8px')
      await page.addStyleTag({content:':root { font-size:200% }'})
      await checkPillPadding(chip)
      const gap = await chip.evaluate(el => {
        const glyph = document.createRange()
        glyph.selectNodeContents(el.firstElementChild!)
        return el.querySelector('.reaction-count')!.getBoundingClientRect().left - glyph.getBoundingClientRect().right
      })
      expect(gap).toBeCloseTo(8,0)
    })

    test('New chat resumes the selected member’s draft and reading position after an arrival', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      const messages = Array.from({length:40},(_,i) => ({
        ...base, id:'chat'+i, message:'Delivery '+i, createdAt:new Date(Date.now()-(40-i)*60000).toISOString(),
      }))
      await open(page,messages)
      const button = (name:string) => page.getByRole('button',{name,exact:true})
      const log = page.getByRole('log')
      const chat = page.locator('.relay-composer textarea')
      await chat.fill('Chat draft')
      const anchor = log.locator('[data-message-id=chat17]')
      const offset = () => anchor.evaluate(el => el.getBoundingClientRect().top)
      await anchor.evaluate(async el => {
        el.scrollIntoView({block:'center'})
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      await expect(anchor).toBeInViewport()
      const start = await offset()
      await press(button('Back to Relay'))
      await expect(page.locator('.message-contact').filter({hasText:'Kevin McCarthy'})).toContainText('Chat draft')
      await press(button('New'))
      await expect(page.getByRole('heading',{name:'New chat'})).toBeVisible()
      await expect(log).toHaveCount(0)
      await receive(page,[{...base,id:'arrival',message:'New delivery',createdAt:new Date().toISOString()}])
      const to = page.getByRole('combobox',{name:'To',exact:true})
      await to.fill('Kevin')
      await expect(page.getByRole('option',{name:/Kevin McCarthy/})).toBeVisible()
      await to.press('ArrowDown')
      await to.press('Enter')
      await press(button('Open chat'))
      await expect(chat).toHaveValue('Chat draft')
      await expect(log).toContainText('New delivery')
      await expect.poll(async () => Math.abs(await offset()-start)).toBeLessThan(2)
      const tools = page.getByRole('group',{name:'Conversation tools'})
      await expect(tools.getByRole('button')).toHaveAccessibleName('Search thread')
    })

    test('thread search paints visible matches without moving text or the log', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      await open(page, Array.from({length:20},(_,i) => ({...base,id:'m'+i,
        createdAt:new Date(Date.now()-(30-i)*1000).toISOString(),
        message:i === 19 ? 'Avery left a coffee for Will.\nOffice pickup today.' : 'Note ' + i})))
      const log = page.getByRole('log')
      const text = log.locator('[data-message-id=m19] p')
      await press(page.getByRole('button',{name:'Search thread'}))
      const field = page.getByRole('searchbox',{name:'Search thread'})
      const before = await characterPositions(text)
      const scroll = await log.evaluate(node => node.scrollTop)
      expect(scroll).toBeGreaterThan(0)
      for (const term of ['A','Av','f','ff','off','office','']) {
        await field.fill(term)
        expect(await characterPositions(text)).toEqual(before)
        expect(await log.evaluate(node => node.scrollTop)).toBe(scroll)
      }
    })

    test('skill notices keep unavailable skills readable and searchable across the pill', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      // A historical decision with no matching personal skill or Agent access.
      await open(page,[{...base,kind:'skills',id:'declined',createdAt:new Date().toISOString(),
        message:'Declined promotion for “Inventory report”.'}])
      const notice = page.getByRole('log').locator('.skill-notice')
      const pill = notice.getByRole('button',{name:'Inventory report'})
      await expect(notice.locator('.entry-meta strong')).toHaveText('Codename')
      await expect(notice.locator('p')).toHaveText('Inventory report was declined for the workspace.')
      await expect(notice.locator('.avatar .company-logo')).toHaveCSS('background-color',
        mobile ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
      await expect(notice.locator('[data-presence], .entry-controls, [role=button]')).toHaveCount(0)
      await expect(notice.locator('.entry-stamp time')).toBeVisible()
      await expect(pill).toBeDisabled()
      await expect(pill).toHaveAccessibleDescription('Skill unavailable')
      await checkPillPadding(pill)
      await press(page.getByRole('button',{name:'Search thread'}))
      const field = page.getByRole('searchbox',{name:'Search thread'})
      const before = await characterPositions(notice)
      await field.fill('report was')
      await expect(page.locator('.thread-search output')).toHaveText('1/1')
      expect(await searchHits(notice,'relay-current')).toMatchObject([{text:'report'},{text:' was'}])
      expect(await characterPositions(notice)).toEqual(before)
      await field.fill('report')
      expect(await searchHits(pill,'relay-current')).toMatchObject([{text:'report',visible:true}])
      expect(await characterPositions(notice)).toEqual(before)
    })

    test('thread search cycles through literal occurrences and collapsed replies', async ({page}) => {
      if (mobile) await page.setViewportSize({width:320,height:640})
      const at = (i:number) => new Date(Date.now() - (60-i)*60000).toISOString()
      await open(page,[
        {...base,id:'parent',message:'[Part] and [PART]',createdAt:at(0)},
        {...own,id:'child',replyTo:'parent',message:'Reply [part]',createdAt:at(1)},
        ...Array.from({length:36},(_,i) => ({...base,id:'n'+i,message:'Note '+i,createdAt:at(i+2)})),
        {...base,id:'last',message:'Another [pArt]',createdAt:at(40)},
      ])
      const start = page.getByRole('button',{name:'Search thread'})
      const field = page.getByRole('searchbox',{name:'Search thread'})
      const back = page.getByRole('button',{name:'Previous match'})
      const next = page.getByRole('button',{name:'Next match'})
      const count = page.locator('.thread-search output')
      const log = page.getByRole('log')
      const active = () => searchHits(log,'relay-current')
      const reply = page.locator('[data-message-id=child]')
      await expect(reply).toHaveCount(0)
      await press(start)
      await expect(field).toBeFocused()
      await expect(back).toBeDisabled()
      await field.fill('[part]')
      await expect(count).toHaveText('4/4')
      const accent = await log.evaluate(el => {
        const sample = document.createElement('span')
        sample.style.color = 'var(--accent)'
        el.after(sample)
        const rgb = getComputedStyle(sample).color
        sample.remove()
        return rgb
      })
      expect(await active()).toEqual([{text:'[pArt]',visible:true,background:accent,decoration:'none',
        outline:'none',shadow:'none'}])
      expect((await searchHits(log)).map(hit => hit.background)).toEqual([accent,accent])
      await press(back)
      await expect(count).toHaveText('3/4')
      expect((await searchHits(reply,'relay-current')).map(hit => hit.text)).toEqual(['[part]'])
      expect((await active())[0].visible).toBe(true)
      await expect(reply.getByRole('button',{name:'Reply',exact:true})).toHaveCount(0)
      // The expanded reply above the reader collapses when focus leaves search.
      const line = page.locator('[data-message-id=n18]')
      const offset = () => line.evaluate(el => el.getBoundingClientRect().top - el.closest('.thread-log')!.getBoundingClientRect().top)
      await line.evaluate(async el => {
        el.scrollIntoView({block:'center'})
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      expect((await active())[0].visible).toBe(false)
      const before = await offset()
      await field.blur()
      await expect(reply).toHaveCount(0)
      await expect.poll(offset).toBeCloseTo(before,0)
      await press(start)
      await expect(reply).toBeVisible()
      await expect.poll(offset).toBeCloseTo(before,0)
      await field.press('ArrowUp')
      await expect(count).toHaveText('2/4')
      expect(await active()).toMatchObject([{text:'[PART]',visible:true}])
      await field.press('Shift+Enter')
      expect(await active()).toMatchObject([{text:'[Part]'}])
      await field.press('ArrowUp')
      await expect(count).toHaveText('4/4')
      await press(next)
      await expect(count).toHaveText('1/4')
      await field.press('Enter')
      await field.press('ArrowDown')
      await expect(count).toHaveText('3/4')
      await field.dispatchEvent('keydown',{key:'Enter',isComposing:true})
      await expect(count).toHaveText('3/4')
      await field.fill('Not found')
      await expect(count).toHaveText('No matches')
      await expect(next).toBeDisabled()
      expect(await active()).toEqual([])
      expect(await page.locator('.thread-header').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
      await field.press('Escape')
      await expect(start).toBeFocused()
      await expect(reply).toHaveCount(0)
      await press(start)
      await expect(field).toHaveValue('Not found')
      await field.fill('')
      await press(page.getByRole('button',{name:'Close search'}))
      await expect(field).toHaveCount(0)
      await expect(start).toBeFocused()
      await press(start)
      await expect(field).toHaveValue('')
    })

    test('thread search hides on blur and remembers the query and reading position per conversation', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      const messages = Array.from({length:52},(_,i) => ({...base,id:'m'+i,
        message:i === 2 || i === 50 ? 'Shipment '+i : 'Note '+i,
        createdAt:new Date(Date.now() - (60-i)*1000).toISOString()}))
      await open(page,messages)
      const log = page.getByRole('log')
      const start = page.getByRole('button',{name:'Search thread'})
      const field = page.getByRole('searchbox',{name:'Search thread'})
      const previous = page.getByRole('button',{name:'Previous match'})
      const middle = log.locator('[data-message-id=m23]')
      const position = () => log.evaluate(node => node.scrollTop)
      const count = page.locator('.thread-search output')
      await press(start)
      await field.fill('Shipment')
      await expect(count).toHaveText('2/2')
      await previous.focus()
      await expect(previous).toBeFocused()
      await press(previous)
      await expect(count).toHaveText('1/2')
      expect(await searchHits(log,'relay-current')).toMatchObject([{visible:true}])
      await field.focus()
      await middle.evaluate(node => node.scrollIntoView({block:'center'}))
      expect(await searchHits(log,'relay-current')).toMatchObject([{visible:false}])
      const top = await position()
      expect(top).toBeGreaterThan(0)
      const composer = page.locator('.relay-composer textarea')
      await press(composer)
      await expect(start).toBeVisible()
      await expect(composer).toBeFocused()
      expect(await searchHits(log)).toEqual([])
      expect(await searchHits(log,'relay-current')).toEqual([])
      await expect.poll(position).toBeCloseTo(top,0)
      await press(start)
      await expect(field).toHaveValue('Shipment')
      await expect(count).toHaveText('1/2')
      await expect.poll(position).toBeCloseTo(top,0)
      await field.press('Escape')
      await press(page.getByRole('button',{name:'Back to Relay'}))
      const contact = (name:string) => page.locator('.message-contact').filter({hasText:name})
      await press(contact('Kyle McCarthy'))
      await press(start)
      await expect(field).toHaveValue('')
      await field.press('Escape')
      await press(page.getByRole('button',{name:'Back to Relay'}))
      await press(contact('Kevin McCarthy'))
      await expect(middle).toBeInViewport()
      await expect.poll(position).toBeCloseTo(top,0)
      await press(start)
      await expect(field).toHaveValue('Shipment')
      await expect.poll(position).toBeCloseTo(top,0)
      await field.press('ArrowDown')
      await expect(count).toHaveText('2/2')
      expect(await searchHits(log,'relay-current')).toMatchObject([{visible:true}])
    })

    test('short histories rise with mobile arrivals and stay top-aligned on desktop', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      const at = (i:number) => new Date(Date.now() + i * 1000).toISOString()
      await open(page,[{...base, id:'first', message:'Before', createdAt:at(0)}])
      const log = page.getByRole('log')
      const list = log.locator('.thread-history')
      const first = log.locator('[data-message-id=first]')
      const edge = () => log.evaluate((node, mobile) => {
        const frame = node.getBoundingClientRect()
        const history = node.querySelector('.thread-history')!.getBoundingClientRect()
        return Math.abs(mobile ? frame.bottom - history.bottom : frame.top - history.top)
      },mobile)
      await expect.poll(edge).toBeLessThan(1)
      const before = (await first.boundingBox())!.y
      await list.evaluate(node => (node as HTMLElement).style.setProperty('--nav-duration-ms','30000'))
      await receive(page,[{...base,id:'next',message:'Two lines\nof text',createdAt:at(1)}])
      await expect(log.locator('.thread-entry')).toHaveCount(2)
      if (mobile) {
        const sample = (fraction:number) => list.evaluate((node, fraction) => {
          const animation = node.getAnimations()[0]
          animation.pause()
          animation.currentTime = Number(animation.effect!.getTiming().duration) * fraction
          return node.querySelector('.thread-entry')!.getBoundingClientRect().top
        },fraction)
        expect(await sample(0)).toBeCloseTo(before,0)
        const middle = await sample(.4)
        expect(middle).toBeLessThan(before)
        // A second delivery continues from the unfinished frame.
        await receive(page,[{...base,id:'final',message:'Third',createdAt:at(2)}])
        await expect(log.locator('.thread-entry')).toHaveCount(3)
        expect(await sample(0)).toBeCloseTo(middle,0)
        await list.evaluate(node => node.getAnimations()[0].finish())
        await expect.poll(edge).toBeLessThan(1)
        expect((await first.boundingBox())!.y).toBeLessThan(middle)
      } else expect((await first.boundingBox())!.y).toBeCloseTo(before,0)
      await page.emulateMedia({reducedMotion:'reduce'})
      await receive(page,[{...base,id:'end',message:'No motion',createdAt:at(3)}])
      await expect(log).toContainText('No motion')
      expect(await list.evaluate(node => node.getAnimations().length)).toBe(0)
      expect(await edge()).toBeLessThan(1)
    })

    if (mobile) test('the first arrival to overflow a short history pins the date without another scroll', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      const now = new Date(2026,11,18,14).getTime()
      await page.clock.setFixedTime(now)
      await open(page,[{...base,id:'first',message:'Delivery schedule',createdAt:new Date(now-60000).toISOString()}])
      const log = page.getByRole('log')
      const date = log.locator('.thread-day time')
      await expect(date).toHaveCSS('color','rgb(82, 82, 87)')
      await receive(page,[{...base,id:'second',message:'Next delivery\n'.repeat(30),createdAt:new Date(now).toISOString()}])
      await expect(log.locator('[data-message-id=second]')).toBeVisible()
      await log.locator('.thread-history').evaluate(async node => {
        await Promise.allSettled(node.getAnimations().map(animation => animation.finished))
      })
      expect(await log.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
      await expect(date).toHaveCSS('color','rgb(0, 0, 0)')
    })

    if (mobile) test('long mobile conversations keep the date pinned and follow a resizing keyboard only at the end', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      const now = new Date(2026,11,18,14).getTime()
      await page.clock.setFixedTime(now)
      await open(page,Array.from({length:24},(_,i) => ({
        ...base,id:'m'+i,message:'Line '+i,createdAt:new Date(now - (25-i)*60000).toISOString(),
      })))
      const log = page.getByRole('log')
      const list = log.locator('.thread-history')
      const input = page.locator('.relay-composer textarea')
      await list.evaluate(node => (node as HTMLElement).style.setProperty('--nav-duration-ms','30000'))
      await input.pressSequentially('Latest')
      await input.press('Enter')
      await expect(input).not.toBeFocused()
      await expect(log).toContainText('Latest')
      const middle = await list.evaluate(node => {
        const animations = node.getAnimations({subtree:true}).filter(item => {
          const target = (item.effect as KeyframeEffect).target
          return target === node || target?.classList.contains('thread-day')
        })
        for (const animation of animations) {
          animation.pause()
          animation.currentTime = Number(animation.effect!.getTiming().duration) * .5
        }
        const drift = node.querySelector('.thread-day')!.getBoundingClientRect().top - node.closest('.thread-log')!.getBoundingClientRect().top
        for (const animation of animations) animation.finish()
        return {drift, count:animations.length}
      })
      expect(middle.count).toBeGreaterThan(0)
      expect(Math.abs(middle.drift)).toBeLessThan(1)

      const keyboard = async (height:number) => {
        await page.evaluate(height => {
          const viewport = window.visualViewport!
          Object.defineProperty(viewport,'height',{value:height,configurable:true})
          viewport.dispatchEvent(new Event('resize'))
        },height)
        await expect.poll(() => log.evaluate(node => node.closest('.work-body')!.getBoundingClientRect().bottom)).toBeCloseTo(height,0)
      }
      await input.tap()
      for (const height of [410,680]) {
        await keyboard(height)
        await expect.poll(() => log.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThanOrEqual(1)
      }
      await log.evaluate(node => node.scrollTop = 250)
      await keyboard(410)
      expect(await log.evaluate(node => node.scrollTop)).toBeCloseTo(250,0)
    })

    test('only the author can change a chat and deleting a parent preserves replies', async ({page}) => {
      const createdAt = new Date().toISOString()
      await open(page,[
        {...own, createdAt, id:'parent', message:'First draft', reactions:{'👍':['admin']}},
        {...base, createdAt, id:'child', message:'Following up', replyTo:'parent'},
        {...own, createdAt, id:'single', message:'One-off'},
      ])
      const parent = page.locator('[data-message-id=parent]')
      const child = page.locator('[data-message-id=child]')
      const single = page.locator('[data-message-id=single]')
      const dialog = page.getByRole('dialog')
      const choose = async (row:Locator, name:string) => {
        if (mobile && await row.getAttribute('data-selected') !== 'true') await row.locator('p').tap()
        else if (!mobile) await row.hover()
        await press(row.getByRole('button',{name:'Message actions'}))
        await press(page.getByRole('menuitem',{name}))
      }

      await expect(parent.locator('.entry-stamp .icon-button')).toHaveCount(3)
      await expect(parent.locator('.entry-actions .reaction-trigger')).toBeVisible()
      await choose(parent,'Edit message')
      await dialog.getByLabel('Message text').fill('Updated draft')
      await press(dialog.getByRole('button',{name:'Save changes'}))
      await expect(parent.locator('p')).toHaveText('Updated draft (edited)')
      await expect(parent.locator('.reaction-chip')).toHaveCount(1)
      await choose(parent,'Delete message')
      await press(dialog.getByRole('button',{name:'Cancel'}))
      await expect(parent.locator('p')).toHaveText('Updated draft (edited)')
      await choose(parent,'Delete message')
      await press(dialog.getByRole('button',{name:'Delete message'}))
      await expect(parent.locator('p')).toHaveText('Message deleted')
      const retained = parent.locator('.reaction-chip')
      await expect(retained).toHaveText('👍1')
      await expect(retained).toHaveAttribute('aria-disabled','true')
      await expect(parent.locator('.reaction-trigger')).toHaveCount(0)
      await retained.dispatchEvent('click')
      await expect(retained).toHaveText('👍1')
      await expect(parent.locator('.entry-controls')).toHaveCount(0)
      const summary = parent.getByRole('button',{name:'1 reply'})
      if (await summary.getAttribute('aria-expanded') !== 'true') await press(summary)
      await expect(child).toContainText('Following up')
      await expect(child.locator('.entry-stamp .icon-button')).toHaveCount(1)
      await expect(child.getByRole('button',{name:'Add reaction'})).toHaveCount(1)
      await press(child.locator('p'))
      await expect(page.getByRole('form',{name:'Thread reply'})).toHaveCount(0)
      if (mobile) await press(page.getByRole('button',{name:'Back to conversation'}))
      await choose(single,'Delete message')
      await press(dialog.getByRole('button',{name:'Delete message'}))
      await expect(single).toHaveCount(0)
      await page.reload()
      await expect(parent).toBeVisible()
      await expect(retained).toHaveText('👍1')
      await expect(parent.locator('.reaction-trigger')).toHaveCount(0)
    })

    test('a group reply link keeps the parent selected through reload, sending and managing your own reply', async ({page}) => {
      const now = Date.now()
      await open(page,[
        {...group,id:'parent',message:'Delivery status?',createdAt:new Date(now-60000).toISOString()},
        {...group,id:'update',replyTo:'parent',senderId:'finance',message:'In transit',createdAt:new Date(now-30000).toISOString()},
      ], groupId)
      await page.evaluate(() => {location.hash = 'relay/update'})
      const linked = page.locator('[data-message-id=update]')
      const editor = page.getByRole('textbox',{name:'Reply to Kevin McCarthy'})
      await expect(linked).toBeInViewport()
      await expect(editor).toBeVisible()
      await page.reload()
      await expect(linked).toBeInViewport()
      await editor.fill('Arriving soon')
      await press(linked.locator('p'))
      await expect(editor).toHaveValue('Arriving soon')
      await press(page.getByRole('button',{name:'Send reply'}))
      const replies = page.locator('.inline-replies .thread-entry')
      await expect(replies.locator('p')).toHaveText(['In transit','Arriving soon'])
      await expect(page.locator('.thread-entry[data-selected=true] p')).toHaveText('Delivery status?')
      const mine = replies.last()
      const choose = async (name:string) => {
        if (!mobile) await mine.hover()
        await press(mine.getByRole('button',{name:'Message actions'}))
        await press(page.getByRole('menuitem',{name}))
      }
      const dialog = page.getByRole('dialog')
      await choose('Edit message')
      await dialog.getByLabel('Message text').fill('Arrived')
      await press(dialog.getByRole('button',{name:'Save changes'}))
      await expect(mine.locator('p')).toHaveText('Arrived (edited)')
      await choose('Delete message')
      await press(dialog.getByRole('button',{name:'Delete message'}))
      await expect(replies.locator('p')).toHaveText(['In transit'])
      await expect(editor).toBeVisible()
    })

    test('remembers the open branch and reading position per contact', async ({page}) => {
      const messages: Notice[] = []
      const at = (i:number) => new Date(Date.now() - (75-i)*60000).toISOString()
      for (let i=0; i<45; i++) messages.push({...base,id:'m'+i,message:'Note '+i,createdAt:at(i)})
      for (let i=0; i<22; i++) messages.push({...base,id:'r'+i,replyTo:'m16',message:'Update '+i,createdAt:at(45+i)})
      await open(page,messages)
      const log = page.locator('.thread-log')
      const summary = page.locator('.reply-summary')
      const position = () => log.evaluate(el => el.scrollTop)
      const center = (row:Locator) => row.evaluate(async el => {
        el.scrollIntoView({block:'center'})
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      await center(summary)
      const main = await position()
      await press(summary)
      await expect(page.locator('.inline-replies')).toBeVisible()
      await log.evaluate(node => Promise.all(node.parentElement!.getAnimations({subtree:true})
        .filter(animation => animation.effect?.getTiming().iterations === 1).map(animation => animation.finished.catch(() => {}))))
      await center(page.locator('[data-message-id=r11]'))
      const before = await position()
      expect(before).toBeGreaterThan(0)
      const contact = (name:string) => page.locator('.message-contact').filter({hasText:name})
      // On a phone the thread fills the screen. A notification can switch
      // conversations without backing out of the thread first.
      if (mobile) await page.evaluate(() => {location.hash='relay/with/finance'})
      else await press(contact('Kyle McCarthy'))
      await expect(page.getByRole('region',{name:'Conversation with Kyle McCarthy'})).toBeVisible()
      if (mobile) await press(page.getByRole('button',{name:'Back to Relay'}))
      await press(contact('Kevin McCarthy'))
      await expect(summary).toHaveAttribute('aria-expanded','true')
      await expect(page.locator('[data-message-id=r11]')).toBeInViewport()
      await expect.poll(position).toBeCloseTo(before,0)
      await page.reload()
      await expect(summary).toHaveAttribute('aria-expanded','true')
      await expect(page.locator('[data-message-id=r11]')).toBeInViewport()
      await expect.poll(position).toBeCloseTo(before,0)
      if (mobile) {
        await press(page.getByRole('button',{name:'Back to conversation'}))
        await expect.poll(position).toBeCloseTo(main,0)
      } else await press(summary)
      await expect(page.locator('.inline-replies')).toBeHidden()
      // The linked reply is a scroll destination, while its parent owns the draft.
      await page.evaluate(() => {location.hash = 'relay/r19'})
      await expect(page.locator('[data-message-id=r19]')).toBeInViewport()
      await expect(page.locator('.thread-entry[data-selected=true]')).toHaveAttribute('data-message-id','m16')
    })

    test('reload resumes a linked conversation independently for each profile', async ({page,context}) => {
      const messages = ['ops','finance'].flatMap(userId => Array.from({length:42},(_,i) => ({
        ...base,userId,id:userId+i,message:'Private line '+i,
        createdAt:new Date(Date.now()-(45-i)*1000).toISOString(),
      })))
      await open(page,messages)
      const place = async (tab:Page,id:string) => {
        const line = tab.locator('[data-message-id="'+id+'"]')
        await line.evaluate(async el => {
          el.scrollIntoView({block:'center'})
          await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        })
        return tab.locator('.thread-log').evaluate(el => el.scrollTop)
      }
      const position = (tab:Page) => tab.locator('.thread-log').evaluate(el => el.scrollTop)
      await page.evaluate(() => {location.hash = 'relay/ops41'})
      await expect(page.locator('[data-message-id=ops41]')).toBeInViewport()
      await expect.poll(() => page.evaluate(() => history.state?.relayMessage)).toBe('ops41')
      const first = await place(page,'ops12')
      await page.reload()
      await expect.poll(() => position(page)).toBeCloseTo(first,0)
      const other = await context.newPage()
      await other.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','finance'))
      await other.goto('./dashboard.html#relay/with/admin')
      await expect(other.locator('[data-message-id=finance41]')).toBeInViewport()
      const second = await place(other,'finance28')
      expect(second).toBeGreaterThan(first)
      await other.reload()
      await expect.poll(() => position(other)).toBeCloseTo(second,0)
      await other.close()
      await page.reload()
      await expect.poll(() => position(page)).toBeCloseTo(first,0)
      expect(await page.evaluate(() => Object.keys(localStorage)
        .filter(key => key.startsWith('codename.relay.reading.')).map(key => localStorage.getItem(key)).join('')))
        .not.toContain('Private line')
      await page.evaluate(() => {location.hash = 'relay/ops38'})
      await expect(page.locator('[data-message-id=ops38]')).toBeInViewport()
    })

    test('keeps the same line in view as the first and last reaction change above it', async ({page}) => {
      const messages = Array.from({length:40},(_,i) => ({...base,id:'m'+i,message:'Line '+i,
        createdAt:new Date(Date.now() - (42-i)*1000).toISOString()}))
      await open(page,[...messages])
      const row = page.locator('[data-message-id=m20]')
      await row.evaluate(async el => {
        el.scrollIntoView({block:'center'})
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      const y = () => row.evaluate(el => el.getBoundingClientRect().top)
      const before = await y()
      const earlier = page.locator('[data-message-id=m1]')
      await receive(page,[{...messages[1],reactions:{'👍':['admin']}}])
      await expect(earlier.locator('.reaction-chip')).toHaveCount(1)
      await earlier.locator('.entry-actions').evaluate(async el => {
        await Promise.all(el.parentElement!.getAnimations().map(animation => animation.finished))
      })
      await expect.poll(y).toBeCloseTo(before,0)
      await receive(page,[messages[1]])
      await expect(earlier.locator('.entry-actions')).toHaveCount(0)
      await expect.poll(y).toBeCloseTo(before,0)
      await expect(page.locator('.jump-latest')).toBeHidden()
    })

    test('a day fades into a pill only while pinned, without moving the date or the messages', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      const now = await page.evaluate(() => new Date(2026,11,18,14).getTime())
      await page.clock.setFixedTime(now)
      await open(page,Array.from({length:20},(_,i) => ({
        ...base,id:'m'+i,message:'Delivery '+i,createdAt:new Date(now - (1460-i)*60000).toISOString(),
      })))
      const log = page.getByRole('log')
      const date = log.locator('.thread-day time')
      const scroll = (y:number) => log.evaluate((node,y) => node.scrollTop = y,y)
      const paint = () => date.evaluate(node => ({
        color:getComputedStyle(node).color, opacity:getComputedStyle(node,'::before').opacity,
      }))
      const plain = {color:mobile ? 'rgb(82, 82, 87)' : 'rgb(172, 173, 176)', opacity:'0'}
      const pinned = {color:mobile ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)', opacity:'1'}
      await expect(date).toHaveText('Yesterday')
      await scroll(0)
      await expect.poll(paint).toEqual(plain)
      const original = (await date.boundingBox())!
      const height = await log.evaluate(node => node.scrollHeight)
      // Stretch just these two transitions to inspect both directions deterministically.
      await date.evaluate(node => node.style.setProperty('--control-duration','30s'))
      for (const y of [64,0]) {
        await scroll(y)
        await expect.poll(() => date.evaluate(node => node.getAnimations({subtree:true}).length)).toBe(2)
        const middle = await date.evaluate(node => {
          const animations = node.getAnimations({subtree:true})
          for (const animation of animations) {
            animation.pause()
            animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
          }
          const color = getComputedStyle(node).color
          const opacity = Number(getComputedStyle(node,'::before').opacity)
          for (const animation of animations) animation.finish()
          return {color,opacity}
        })
        expect(middle.opacity).toBeGreaterThan(0)
        expect(middle.opacity).toBeLessThan(1)
        expect([plain.color,pinned.color]).not.toContain(middle.color)
        await expect.poll(paint).toEqual(y ? pinned : plain)
        expect((await date.boundingBox())!.y).toBeCloseTo(original.y,0)
        expect(await log.evaluate(node => node.scrollHeight)).toBe(height)
      }
    })

    test('selecting the last three messages switches the reply target and sends to the selected parent', async ({page}) => {
      const now = Date.now()
      await open(page,Array.from({length:24},(_,i) => ({
        ...(i % 2 ? base : own),id:'m'+i,message:'Dispatch '+i,createdAt:new Date(now - (24-i)*60000).toISOString(),
      })))
      const log = page.getByRole('log')
      const main = page.getByRole('form',{name:'Chat input'}).getByRole('textbox')
      const reply = page.getByRole('form',{name:'Thread reply'}).getByRole('textbox')
      const preview = page.locator('.reply-target')
      await main.fill('Separate draft')
      for (const i of [23,22,21,23]) {
        const item = log.locator('[data-message-id=m'+i+']')
        await press(item.locator('p'))
        const target = 'Reply to ' + (i % 2 ? 'Kevin McCarthy' : 'Alex Morgan')
        await expect(item).toHaveAttribute('data-selected','true')
        await expect(log.locator('[data-selected=true]')).toHaveCount(1)
        await expect(preview).toHaveText(target)
        await expect(preview).toBeInViewport({ratio:.99})
        await expect(reply).toHaveAccessibleName(target)
        await expect(reply).toBeFocused()
        await expect(item).toBeInViewport({ratio:.99})
      }
      await reply.fill('Confirmed')
      await press(page.getByRole('button',{name:'Send reply'}))
      const last = log.locator('.thread-item').filter({has:page.locator('[data-message-id=m23]')})
      await expect(last.locator('.inline-replies p')).toHaveText('Confirmed')
      await press(page.getByRole('button',{name:'Cancel reply'}))
      await expect(main).toHaveValue('Separate draft')
    })

    test('the last post stays selectable and a group notice is centered, muted and searchable', async ({page}) => {
      const now = Date.now()
      await open(page,Array.from({length:24},(_,i) => ({
        ...group,id:'m'+i,message:'Delivery '+i,createdAt:new Date(now - (24-i)*60000).toISOString(),
      })),groupId)
      const log = page.getByRole('log')
      const bottom = log.locator('.thread-entry').last()
      await expect(bottom).toBeInViewport({ratio:.99})
      await expect(log.locator('.thread-day[data-pinned]')).toBeVisible()
      const composer = page.locator('.relay-composer textarea')
      if (!mobile) {
        await composer.hover()
        await bottom.hover()
        await expect(bottom.getByRole('button',{name:'Reply'})).toHaveCSS('opacity','1')
      }
      // The timestamp is part of the same selection target as the message body.
      await press(bottom.locator('.entry-meta time'))
      await expect(bottom).toHaveAttribute('data-selected','true')
      await expect(composer).toBeFocused()
      await expect(bottom).toBeInViewport({ratio:.99})
      await press(bottom.locator('p'))
      await expect(bottom).toHaveAttribute('data-selected','false')
      await composer.fill('Keep this draft')
      await receive(page,[{...group,id:'added',addedId:'finance',message:'Member added',createdAt:new Date(now).toISOString()}])
      const notice = log.locator('.thread-notice')
      const label = 'Kevin McCarthy added Kyle McCarthy to the chat'
      await expect(notice).toHaveText(label)
      await log.evaluate(node => node.scrollTop = node.scrollHeight)
      await expect(notice).toBeInViewport({ratio:.99})
      await expect(notice).toHaveCSS('text-align','center')
      await expect(notice.locator('.avatar, [data-presence], button, [role=button]')).toHaveCount(0)
      await expect(notice).toHaveCSS('color',await page.locator('.thread-title small')
        .evaluate(el => getComputedStyle(el).color))
      if (!mobile) await notice.hover()
      await expect(notice).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
      await press(notice)
      await expect(log.locator('[data-selected=true]')).toHaveCount(0)
      await expect(page.locator('.reply-target')).toHaveCount(0)
      await expect(composer).toHaveValue('Keep this draft')
      await press(page.getByRole('button',{name:'Search thread'}))
      await page.getByRole('searchbox',{name:'Search thread'}).fill('added Kyle')
      expect(await searchHits(notice,'relay-current')).toMatchObject([{text:'added Kyle',visible:true}])
    })

    test('a centered date pill fades out at the last message and leaves messages interactive', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      const now = new Date(2026,11,18,14).getTime()
      await page.clock.setFixedTime(now)
      const messages:Notice[] = Array.from({length:24},(_,i) => ({
        ...base,id:'m'+i,message:'Line '+i,createdAt:new Date(now - (25-i)*60000).toISOString(),
      }))
      messages.unshift({...base,id:'first',message:'Previous day',createdAt:new Date(now - 86500000).toISOString()},
        {...base,id:'last',message:'Last message',createdAt:new Date(now - 86400000).toISOString()})
      await open(page,messages)
      await page.addStyleTag({content:':root { font-size:113% }'})
      const log = page.getByRole('log')
      const date = log.locator('.thread-day').last()
      const pill = date.locator('time')
      await expect(pill).toHaveText('Today')
      await checkPillPadding(pill)
      await expect(date).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
      for (const position of [341.5,467.25,292.75]) {
        await log.evaluate((node,y) => node.scrollTop = y, position)
        await expect(pill).toHaveCSS('color',mobile ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
        await expect(pill).toHaveCSS('transition-duration','0s')
        const box = await pill.evaluate(node => {
          const rect = node.getBoundingClientRect()
          const log = node.closest('.thread-log')!
          const viewport = log.getBoundingClientRect()
          const y = rect.top + rect.height / 2
          return {
            gap:rect.top - viewport.top, width:rect.width / log.clientWidth,
            center:(rect.left + rect.right - log.clientWidth) / 2 - viewport.left,
            rounded:parseFloat(getComputedStyle(node).borderRadius) >= rect.height / 2,
            reachable:[rect.left - 12, rect.right + 12].every(x => document.elementFromPoint(x,y)?.closest('.thread-entry')),
          }
        })
        expect(box.gap).toBeGreaterThan(0)
        expect(box.gap).toBeLessThan(16)
        expect(Math.abs(box.center)).toBeLessThan(1)
        expect(box.width).toBeLessThan(.5)
        expect(box.rounded).toBe(true)
        expect(box.reachable).toBe(true)
      }
      await log.evaluate(node => node.scrollTop = 0)
      await expect(log.locator('.thread-day').first()).toBeVisible()
      await expect(pill).toHaveCSS('color',mobile ? 'rgb(82, 82, 87)' : 'rgb(172, 173, 176)')

      // The whole outgoing pill disappears as the last message reaches its lower edge.
      // The next date stays plain until it actually pins, even on quick reversals.
      const [boundary,height] = await log.evaluate(node => [
        node.querySelector('[data-message-id=last]')!.getBoundingClientRect().bottom -
          node.querySelector('.thread-history')!.getBoundingClientRect().top,
        node.querySelector('.thread-day')!.getBoundingClientRect().height,
      ])
      const previous = log.locator('.thread-day').first()
      // Neither a pinned day nor a date in its original position reveals a row's date on hover.
      await log.evaluate(node => node.scrollTop = 12)
      await expect(previous).toHaveAttribute('data-pinned','')
      for (const id of ['first','m0']) {
        const time = log.locator('[data-message-id=' + id + '] .entry-time')
        if (!mobile) await time.hover()
        await expect(time.locator('.message-date')).toHaveCSS('opacity','0')
      }
      for (const visible of [1,.75,.25,0,.5,1]) {
        await log.evaluate((node,y) => node.scrollTop = y,boundary - height * (1+visible))
        await expect.poll(() => previous.evaluate(node => Number(getComputedStyle(node).opacity))).toBeCloseTo(visible,1)
        expect(await pill.evaluate(node => getComputedStyle(node,'::before').opacity)).toBe('0')
      }
      await log.evaluate(node => node.scrollTop = 0)
      await expect(previous).toHaveCSS('opacity','1')
      await expect(previous.locator('time')).toHaveCSS('color',mobile ? 'rgb(82, 82, 87)' : 'rgb(172, 173, 176)')
    })

    test('only selecting a message animates the date beside its time', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      await open(page,[{...base,id:'message',message:'Review the delivery',createdAt:new Date().toISOString()}])
      const row = page.locator('.thread-entry')
      const body = row.locator('p')
      const time = row.locator('.entry-time')
      const date = time.locator('.message-date')
      await time.evaluate(node => node.style.setProperty('--picker-duration-ms','30000'))
      if (!mobile) await time.hover()
      await body.focus()
      await expect(row).toHaveAttribute('data-selected','false')
      await expect(date).toHaveCSS('opacity','0')
      expect(await time.evaluate(node => node.getAnimations({subtree:true}).length)).toBe(0)
      if (mobile) await time.tap()
      else await body.press('Enter')
      await expect(row).toHaveAttribute('data-selected','true')
      await expect.poll(() => date.evaluate(node => node.getAnimations().length)).toBeGreaterThan(0)
      const middle = await time.evaluate(node => {
        const animations = node.getAnimations({subtree:true})
        for (const animation of animations) {
          animation.pause()
          animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
        }
        const opacity = Number(getComputedStyle(node.querySelector('.message-date')!).opacity)
        for (const animation of animations) animation.finish()
        return opacity
      })
      expect(middle).toBeGreaterThan(0)
      expect(middle).toBeLessThan(1)
      await expect(date).toHaveCSS('opacity','1')
      await time.evaluate(node => node.style.removeProperty('--picker-duration-ms'))
      await press(body)
      await expect(row).toHaveAttribute('data-selected','false')
      await expect(date).toHaveCSS('opacity','0')
    })

    test('a selected message keeps its full timestamp after leaving the row, even under a pinned day', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      const now = await page.evaluate(() => new Date(2026,11,18,11,0).getTime())
      await page.clock.setFixedTime(now)
      if (mobile) await page.setViewportSize({width:320,height:740})
      await open(page,Array.from({length:24},(_,i) => ({
        ...own,id:'m'+i,message:'Delivery '+i,createdAt:new Date(now - (1464-i)*60000).toISOString(),
      })))
      await page.addStyleTag({content:':root { font-size:113% }'})
      const log = page.getByRole('log')
      const row = log.locator('[data-message-id=m8]')
      await row.evaluate(node => node.scrollIntoView({block:'center'}))
      const time = row.locator('.entry-meta time')
      await expect(log.locator('.thread-day[data-pinned]')).toHaveText('Yesterday')
      await expect(time.locator('.message-date')).toHaveCSS('opacity','0')
      await press(row.locator('p'))
      const composer = page.locator('.relay-composer textarea')
      if (!mobile) await composer.hover()
      await expect(composer).toBeFocused()
      await expect(row).toHaveAttribute('data-selected','true')
      await expect(time).toHaveText(/^Yesterday at 10:44\s*AM$/)
      await expect(time.locator('.message-date')).toHaveCSS('opacity','1')
      await expect(time.locator('.message-date')).toHaveCSS('transition-duration','0s')
      await expect(time).toBeInViewport({ratio:1})
      expect(await time.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
      const actions = row.locator('.entry-controls button')
      await expect(actions).toHaveCount(3)
      const stamp = (await time.boundingBox())!
      const button = (await actions.first().boundingBox())!
      expect(stamp.x + stamp.width <= button.x || stamp.y >= button.y + button.height - 1).toBe(true)
      const nearby = log.locator('[data-message-id=m9]')
      if (!mobile) await nearby.hover()
      await expect(nearby.locator('.message-date')).toHaveCSS('opacity','0')
      await press(row.locator('p'))
      await expect(row).toHaveAttribute('data-selected','false')
      await expect(time.locator('.message-date')).toHaveCSS('opacity','0')
    })

    test('replies always show the date before their time without a centered date', async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      const now = new Date(2026,11,18,14).getTime()
      await page.clock.setFixedTime(now)
      const at = (days:number,minutes:number) => new Date(now - days*86400000 + minutes*60000).toISOString()
      const messages:Notice[] = [{...base,id:'parent',message:'Original',createdAt:at(390,0)}]
      for (let i=0; i<24; i++) messages.push({...own,id:'r'+i,replyTo:'parent',message:'Reply '+i,
        createdAt:at(i===0 ? 380 : i<12 ? 1 : 0,i-24)})
      // The conversation continues on the parent's day below the replies.
      for (let i=1; i<=12; i++) messages.push({...base,id:'later'+i,message:'Later '+i,createdAt:at(390,i)})
      if (mobile) await page.setViewportSize({width:320,height:700})
      await open(page,messages)
      await page.addStyleTag({content:':root { font-size:113% }'})
      const log = page.getByRole('log')
      const summary = log.getByRole('button',{name:'24 replies'})
      await expect(summary).toHaveAccessibleDescription(/^Last reply Today at 1:59\s*PM$/)
      await press(summary)
      await expect(summary.locator('.reply-latest')).toBeHidden()
      const stamps = log.locator('.inline-replies .entry-meta time')
      await expect(stamps).toHaveCount(24)
      await expect(stamps.first()).toHaveText(/^12\/03\/25, 1:36\s*PM$/)
      await expect(stamps.nth(1)).toHaveText(/^Yesterday at 1:37\s*PM$/)
      await expect(stamps.last()).toHaveText(/^Today at 1:59\s*PM$/)
      await expect(log.locator('.inline-replies .message-date')).toHaveCount(0)
      await expect(log.locator('.thread-day')).toHaveCount(mobile ? 0 : 1)
      if (mobile) await stamps.first().tap()
      else await stamps.first().hover()
      await expect(stamps.first()).toHaveCSS('transition-duration','0s')
      expect(await stamps.evaluateAll(times => times.every(t => t.scrollWidth <= t.clientWidth + 1))).toBe(true)
      if (!mobile) {
        const parent = log.locator('.thread-day')
        await log.evaluate(node => node.scrollTop = 341)
        await expect(parent).toHaveCSS('opacity','0')
        const height = await parent.evaluate(node => node.getBoundingClientRect().height)
        const end = await log.evaluate(node => node.querySelector('.inline-replies')!.getBoundingClientRect().bottom -
          node.querySelector('.thread-history')!.getBoundingClientRect().top)
        await log.evaluate((node,y) => node.scrollTop = y,end-height/2)
        await expect.poll(() => parent.evaluate(node => Number(getComputedStyle(node).opacity))).toBeCloseTo(.5,1)
        await log.evaluate((node,y) => node.scrollTop = y,Math.ceil(end))
        await expect(parent).toHaveCSS('opacity','1')
        await expect(parent.locator('time')).toHaveCSS('color','rgb(255, 255, 255)')
      }
      await press(summary)
      await expect(summary.locator('.reply-latest')).toBeVisible()
      await expect(log.locator('.inline-replies')).toHaveCount(0)
    })

    test('pins the current date and hides Jump as soon as a new message is partially visible', async ({page}) => {
      const now = await page.evaluate(() => new Date(2026,11,18,14).getTime())
      await page.clock.setFixedTime(new Date(now))
      const at = (i:number) => new Date(now + i*60000).toISOString()
      await open(page,Array.from({length:48},(_,i) =>
        ({...base,id:'m'+i,message:'Delivery '+i,createdAt:at(i-50-(i<24?1440:0))})))
      const log = page.locator('.thread-log')
      const jump = page.getByRole('button',{name:'Jump to latest message'})
      const scroll = (index:number) => page.locator('[data-message-id=m'+index+']').evaluate(async el => {
        el.scrollIntoView({block:'center'})
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      const sticky = (date:string) => log.locator('.thread-day').filter({hasText:date}).evaluate(el =>
        el.getBoundingClientRect().top - el.closest('.thread-log')!.getBoundingClientRect().top)
      await scroll(10)
      await expect.poll(() => sticky('Yesterday')).toBeCloseTo(0,0)
      await scroll(32)
      await expect.poll(() => sticky('Today')).toBeCloseTo(0,0)
      const position = await log.evaluate(el => el.scrollTop)
      await receive(page, [
        {...base,id:'incoming',message:'Next',createdAt:at(-1)},
        {...base,id:'newest',message:'Latest',createdAt:at(0)},
      ])
      await expect(jump).toBeVisible()
      if (await jump.locator('span').isVisible()) await checkPillPadding(jump)
      expect(await log.evaluate(el => el.scrollTop)).toBeCloseTo(position,0)
      const tools = page.getByRole('group',{name:'Conversation tools'})
      expect(await jump.evaluate(el => el.getBoundingClientRect().right)).toBeLessThan(
        await tools.evaluate(el => el.getBoundingClientRect().left))
      const alignment = await jump.evaluate(button => {
        const name = button.parentElement!.querySelector('h2')!.getBoundingClientRect()
        const box = button.getBoundingClientRect()
        return {offset: (name.top+name.bottom-box.top-box.bottom)/2, width:name.width, overflows:button.scrollHeight>button.clientHeight}
      })
      expect(Math.abs(alignment.offset)).toBeLessThan(1)
      expect(alignment.width).toBeGreaterThan(42)
      expect(alignment.overflows).toBe(false)
      await log.evaluate(node => {
        const target = node.querySelector('[data-message-id=incoming]')!
        node.scrollTop += target.getBoundingClientRect().top - node.getBoundingClientRect().bottom + 2
      })
      await expect(jump).toBeHidden()
      await expect(page.locator('[data-message-id=newest]')).not.toBeInViewport()
      await scroll(10)
      await expect(jump).toBeVisible()
      await press(jump)
      await expect(page.locator('[data-message-id=newest]')).toBeInViewport({ratio:.99})
      await expect(jump).toBeHidden()
    })
  })
}
