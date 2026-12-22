import { expect, test, type Locator, type Page } from '@playwright/test'
import { createSeed } from '../src/core/seed'
import { checkPillPadding } from './pills'
import type { Notice } from '../src/core/types'

const base = {kind:'chat' as const, userId:'ops', senderId:'admin', read:true}
const own = {...base, userId:'admin', senderId:'ops'}
const storeKey = 'forgeworks.procurement.v1'

async function open(page:Page, notifications:Notice[]) {
  const state = createSeed()
  state.accent = 'Blue'
  state.notifications = notifications.reverse()
  await page.addInitScript(({state, key}) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(state))
  }, {state, key:storeKey})
  await page.goto('./dashboard.html#relay/with/admin')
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
          const line = parseFloat(getComputedStyle(body).lineHeight)
          const reaction = row.querySelector('.reaction-chip')!.getBoundingClientRect()
          return [name.left,body.getBoundingClientRect().left,reaction.left].map(x => x - avatar.right - reference.gap)
            .concat(name.top - row.getBoundingClientRect().top - reference.padding,
              name.top + name.height / 2 - center - reference.name,
              body.getBoundingClientRect().top + line / 2 - center - reference.message)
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
      await expect(chat).toHaveValue('Chat draft')
      await expect(log).toContainText('New delivery')
      await expect.poll(async () => Math.abs(await offset()-start)).toBeLessThan(2)
      const tools = page.getByRole('group',{name:'Conversation tools'})
      await expect(tools.getByRole('button')).toHaveCount(2)
      await expect(tools.getByRole('button',{name:'Search thread'})).toBeVisible()
      await expect(tools.getByRole('button',{name:'Add member'})).toBeVisible()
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
      const active = page.getByRole('log').locator('mark[data-active=true]')
      const reply = page.locator('[data-message-id=child]')
      await expect(reply).toHaveCount(0)
      await press(start)
      await expect(field).toBeFocused()
      await expect(back).toBeDisabled()
      await field.fill('[part]')
      await expect(count).toHaveText('4/4')
      await expect(active).toHaveText('[pArt]')
      const accent = await active.evaluate(el => {
        const sample = document.createElement('span')
        sample.style.color = 'var(--accent)'
        el.after(sample)
        const rgb = getComputedStyle(sample).color
        sample.remove()
        return rgb
      })
      await expect(active).toHaveCSS('background-color',accent)
      await expect(active).toHaveCSS('text-decoration-line','none')
      await expect(active).toHaveCSS('outline-style','none')
      await expect(active).toHaveCSS('box-shadow','none')
      await expect(page.getByRole('log').locator('mark').first()).toHaveCSS('background-color',accent)
      await expect(active).toBeInViewport()
      await press(back)
      await expect(count).toHaveText('3/4')
      await expect(reply.locator('mark')).toHaveText('[part]')
      await expect(active).toBeInViewport()
      // The expanded reply above the reader collapses when focus leaves search.
      const line = page.locator('[data-message-id=n18]')
      const offset = () => line.evaluate(el => el.getBoundingClientRect().top - el.closest('.thread-log')!.getBoundingClientRect().top)
      await line.evaluate(async el => {
        el.scrollIntoView({block:'center'})
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      await expect(active).not.toBeInViewport()
      const before = await offset()
      await field.blur()
      await expect(reply).toHaveCount(0)
      await expect.poll(offset).toBeCloseTo(before,0)
      await press(start)
      await expect(reply).toBeVisible()
      await expect.poll(offset).toBeCloseTo(before,0)
      await field.press('ArrowUp')
      await expect(count).toHaveText('2/4')
      await expect(active).toHaveText('[PART]')
      await expect(active).toBeInViewport()
      await field.press('Shift+Enter')
      await expect(active).toHaveText('[Part]')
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
      await expect(active).toHaveCount(0)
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
      await expect(log.locator('mark[data-active=true]')).toBeInViewport()
      await field.focus()
      await middle.evaluate(node => node.scrollIntoView({block:'center'}))
      await expect(log.locator('mark[data-active=true]')).not.toBeInViewport()
      const top = await position()
      expect(top).toBeGreaterThan(0)
      const composer = page.locator('.relay-composer textarea')
      await press(composer)
      await expect(start).toBeVisible()
      await expect(composer).toBeFocused()
      await expect(log.locator('mark')).toHaveCount(0)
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
      await expect(log.locator('mark[data-active=true]')).toBeInViewport()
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
      await expect(child.locator('.entry-stamp .icon-button')).toHaveCount(2)
      await expect(child.getByRole('button',{name:'Message actions'})).toHaveCount(0)
      if (mobile) await press(page.getByRole('button',{name:'Back to conversation'}))
      await choose(single,'Delete message')
      await press(dialog.getByRole('button',{name:'Delete message'}))
      await expect(single).toHaveCount(0)
      await page.reload()
      await expect(parent).toBeVisible()
      await expect(retained).toHaveText('👍1')
      await expect(parent.locator('.reaction-trigger')).toHaveCount(0)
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
      }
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

    for (const replies of [false,true]) test('a centered date pill leaves messages visible and interactive while scrolling ' +
      (replies ? 'replies' : 'a conversation'), async ({page}) => {
      await page.emulateMedia({reducedMotion:'reduce'})
      const now = new Date(2026,11,18,14).getTime()
      await page.clock.setFixedTime(now)
      const messages:Notice[] = Array.from({length:24},(_,i) => ({
        ...base,id:'m'+i,message:'Line '+i,createdAt:new Date(now - (25-i)*60000).toISOString(),
        replyTo:replies ? 'parent' : undefined,
      }))
      if (replies) messages.unshift({...base,id:'parent',message:'Previous day',createdAt:new Date(now - 86400000).toISOString()})
      await open(page,messages)
      if (replies) await press(page.getByRole('button',{name:'24 replies'}))
      // A wide parent date should never show behind the shorter reply date.
      await page.addStyleTag({content:':root { font-size:113% }'})
      const log = page.getByRole('log')
      const date = log.locator(replies ? '.inline-replies .thread-day' : '.thread-day')
      const pill = date.locator('time')
      await expect(pill).toHaveText('Today')
      await checkPillPadding(pill)
      await expect(date).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
      for (const position of [341.5,467.25,292.75]) {
        await log.evaluate((node,y) => node.scrollTop = y, position)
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
        if (replies) await expect(log.locator('.thread-day').first()).toBeHidden()
      }
      await log.evaluate(node => node.scrollTop = 0)
      await expect(log.locator('.thread-day').first()).toBeVisible()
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
