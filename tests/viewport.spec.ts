import { agentSeed, useAgent } from './agentSeed'
import { expect, test, type Page } from '@playwright/test'
import { createSeed } from '../apps/web/src/core/seed'

test.use({hasTouch:true, viewport:{width:390,height:844}, reducedMotion:'reduce'})

// Browser emulation does not supply a hardware notch or home indicator.
// Exercise the same inset tokens used by Safari, including on rotation.
async function open(page:Page, path:string) {
  await page.goto(path)
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/)
  await page.addStyleTag({content:`
    :root { --safe-top:47px; --safe-bottom:34px; }
    @media (orientation:landscape) {
      :root { --safe-top:0px; --safe-bottom:21px; --safe-left:48px; --safe-right:48px; }
    }`})
  await page.evaluate(() => document.fonts.ready)
}

async function fillsScreen(page:Page, selector:string) {
  const {width,height} = page.viewportSize()!
  await expect.poll(() => page.locator(selector).evaluate(node => {
    const box = node.getBoundingClientRect()
    return [box.x, box.y, box.width, box.height]
  })).toEqual([0,0,width,height])
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
}

test('the public site fills the changing viewport and keeps controls in the safe area', async ({page}) => {
  await open(page,'./')
  for (const height of [844,690,844]) {
    await page.setViewportSize({width:390,height})
    await fillsScreen(page,'.site')
    expect((await page.locator('header').boundingBox())!.y).toBeGreaterThanOrEqual(47)
    const foot = (await page.locator('footer').boundingBox())!
    expect(foot.y + foot.height).toBeCloseTo(height - 34,0)
  }
  await page.getByRole('link',{name:'Sign in'}).tap()
  await expect(page.getByRole('button',{name:'Log in'})).toBeInViewport({ratio:1})
  await page.getByRole('button',{name:'Talk to us'}).tap()
  await fillsScreen(page,'dialog[open]')
  await page.setViewportSize({width:844,height:390})
  await fillsScreen(page,'dialog[open]')
  const submit = page.getByRole('button',{name:'Get in touch'})
  await submit.scrollIntoViewIfNeeded()
  await expect(submit).toBeInViewport({ratio:1})
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await fillsScreen(page,'.site')
  expect((await page.locator('header').boundingBox())!.x).toBeGreaterThanOrEqual(48)

})

for (const user of ['finance', 'admin']) {
  test('Purchase approvals scrolls with the mobile browser for ' + user, async ({page}) => {
    await page.emulateMedia({colorScheme: user === 'finance' ? 'dark' : 'light'})
    await page.addInitScript(id => sessionStorage.setItem('forgeworks.session.user.v1', id), user)
    await page.setViewportSize({width:390, height:690})
    await open(page, './dashboard.html#approvals/REQ-1041')
    const cards = page.locator('.mg-approvals article')
    await expect(cards).toHaveCount(2)
    const header = page.locator('.topbar')
    const filters = page.getByRole('navigation', {name:'Approval queues'})
    const top = (await header.boundingBox())!
    const strip = (await filters.boundingBox())!
    expect(strip.y).toBeCloseTo(top.height)
    await page.mouse.move(195, 430)
    await page.mouse.wheel(0, 100)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(page.locator('.view-bar')).toHaveCSS('--edge-depth', '56px')
    // Emulate the address bar retracting and expanding without a second scrollport.
    for (const height of [844,690]) {
      await page.setViewportSize({width:390, height})
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      expect(await header.boundingBox()).toEqual(top)
      expect(await filters.boundingBox()).toEqual(strip)
      expect(await page.locator('.work-body > .primary-scroll').evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0)
      const last = (await cards.last().boundingBox())!
      expect(last.y + last.height).toBeLessThanOrEqual(height - 34)
    }
    const first = cards.first().locator('.mg-id')
    await first.evaluate(el => el.scrollIntoView({block:'start'}))
    expect((await first.boundingBox())!.y).toBeGreaterThanOrEqual(strip.y + strip.height)
    await filters.getByRole('button', {name:/Awaiting review/}).tap()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await page.setViewportSize({width:390, height:844})
    await fillsScreen(page,'.workspace')
  })
}

test('mobile navigation releases the bottom edge for Safari when page scrolling resumes', async ({page}) => {
  await useAgent(page)
  await open(page, './dashboard.html#catalog')
  const toggle = page.locator('.mobile-toggle')
  const frame = page.locator('#root')
  const alerts = page.locator('.alert-surface')
  // Playwright has no browser toolbar. Check the layout Safari samples, including
  // transparent layers that would be missed by pointer hit testing.
  for (const path of ['agent', 'relay']) {
    await toggle.tap()
    await page.locator(`.nav-panel a[href="#${path}"]`).tap()
    if (path === 'relay') {
      await expect(frame).toHaveCSS('display', 'contents')
      await page.locator('.message-contact').first().tap()
    }
    await expect(frame).toHaveCSS('position', 'fixed')
    await fillsScreen(page, '.workspace')
    await page.goBack()
    if (path === 'relay') {
      await expect(page.locator('.contact-list')).toBeVisible()
      await page.goBack()
    }
    await expect(page.locator('.page-scroll')).toBeVisible()
    await expect.poll(() => frame.evaluate(el => el.getClientRects().length)).toBe(0)
    await expect(alerts).toHaveCSS('height', '0px')
    await page.evaluate(() => window.scrollTo(0, 180))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(180)
  }
})

test('the mobile drawer and settings clear the home indicator over a scrolling page', async ({page}) => {
  await useAgent(page)
  await open(page,'./dashboard.html#catalog')
  await page.evaluate(() => window.scrollTo(0, 160))
  expect(await page.evaluate(() => window.scrollY)).toBe(160)
  const menu = page.getByRole('button',{name:'Open navigation'})
  expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(47)
  await menu.tap()
  const account = page.getByRole('button',{name:/Settings, currently/})
  await expect(account).toBeVisible()
  const bounds = (await account.boundingBox())!
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(844 - 34)
  await account.tap()
  await page.getByRole('menuitem',{name:'Settings',exact:true}).tap()
  await fillsScreen(page,'.settings-dialog[open]')
  expect((await page.locator('.settings-close').boundingBox())!.y).toBeGreaterThanOrEqual(47)
  await page.setViewportSize({width:740,height:360})
  // The section list owns the document in landscape. Its last item should
  // extend past the fold without introducing a nested scroll container.
  const settings = page.locator('.settings-dialog[open]')
  await expect(settings).toHaveCSS('overflow-y','visible')
  await expect.poll(() => settings.boundingBox()).toMatchObject({x:0,y:0,width:740})
  const height = (await settings.boundingBox())!.height
  expect(height).toBeGreaterThan(360)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeCloseTo(height,0)
  const toolbar = (await page.locator('.settings-toolbar').boundingBox())!
  expect(toolbar.x).toBeGreaterThanOrEqual(48)
  expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(740 - 48)
  expect(await settings.evaluate(el => el.matches(':modal'))).toBe(true)
  await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  expect(await page.locator('.settings-toolbar').boundingBox()).toEqual(toolbar)
  const last = (await settings.locator('.nav-link').last().boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(360 - 21)
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
  await expect(account).toBeFocused()
  await expect(page.locator('html')).toHaveJSProperty('scrollTop',160)
})

function largeWorkspace() {
  const state = createSeed()
  for (let index = 0; index < 20; index++) {
    const id = 'person-' + index
    state.users.push({...state.users[0], id, name:'Member ' + index})
    state.grants[id] = state.grants.ops
  }
  return state
}

test('a removed member can reach the last profile using the document scrollbar', async ({page}) => {
  const state = largeWorkspace()
  delete state.grants.ops
  await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
  await open(page, './dashboard.html')
  await expect(page.locator('.profile-picker')).toHaveCSS('overflow-y','visible')
  await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  const last = page.locator('.persona-row').last()
  const box = (await last.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(844 - 34)
  await last.tap()
  await expect(page.locator('.topbar')).toBeInViewport({ratio:1})
  await expect(page.locator('html')).toHaveJSProperty('scrollTop',0)
})

test('the Relay list uses page scroll and restores the reader’s place after a conversation', async ({page}) => {
  await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), largeWorkspace())
  await open(page, './dashboard.html#relay')
  const contacts = page.locator('.contact-list')
  const tools = page.locator('.topbar').getByRole('group',{name:'Relay actions'})
  const root = page.locator('html')
  await expect(contacts).toHaveCSS('overflow-y', 'visible')
  await expect(tools).toBeInViewport({ratio:1})
  const before = await tools.boundingBox()
  await page.evaluate(() => window.scrollTo(0, 260))
  await expect(root).toHaveJSProperty('scrollTop', 260)
  expect(await tools.boundingBox()).toEqual(before)
  await contacts.locator('.message-contact').nth(6).tap()
  await expect(page.locator('.thread-log')).toBeVisible()
  await expect(root).toHaveJSProperty('scrollTop', 0)
  await page.getByRole('button', {name:'Back to Relay'}).tap()
  await expect(root).toHaveJSProperty('scrollTop', 260)
  expect(await tools.boundingBox()).toEqual(before)
  await tools.getByRole('button',{name:'New',exact:true}).tap()
  await expect(page.getByRole('combobox',{name:'To',exact:true})).toBeVisible()
  await expect(root).toHaveJSProperty('scrollTop', 0)
  await page.getByRole('button', {name:'Back to Relay'}).tap()
  await expect(root).toHaveJSProperty('scrollTop', 260)
  const row = contacts.locator('.message-contact').nth(10)
  await row.evaluate(el => el.scrollIntoView({block:'start'}))
  const header = (await page.locator('.topbar').boundingBox())!
  expect((await row.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
})

test('one tap leaves a reply even when the keyboard is holding the composer up', async ({page}) => {
  const state = createSeed()
  state.notifications = [{id:'parent',kind:'chat',userId:'ops',senderId:'admin',read:true,
    createdAt:new Date().toISOString(),message:'Confirm order'}]
  await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data)),state)
  await open(page,'./dashboard.html#relay/with/admin')
  const message = page.getByRole('button',{name:'Confirm order',exact:true})
  const cancel = page.getByRole('button',{name:'Cancel reply'})
  const field = page.locator('.relay-composer textarea')
  const keyboard = (height:number) => page.evaluate(height => {
    Object.defineProperty(visualViewport,'height',{value:height,configurable:true})
    visualViewport!.dispatchEvent(new Event('resize'))
  },height)
  for (const dismiss of [cancel,message]) {
    await message.tap()
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('')
    await field.fill('Temporary reply')
    await keyboard(504)
    await expect.poll(() => page.locator('.work-body').evaluate(el => el.clientHeight)).toBe(504)
    await dismiss.tap()
    await expect(message).toHaveAttribute('aria-pressed','false')
    await expect(cancel).toBeHidden()
    await expect(field).not.toBeFocused()
    await fillsScreen(page,'.work-body')
    await keyboard(844)
  }
})

for (const path of ['agent','relay/with/admin']) {
  test(path + ' releases its fixed frame for Notifications and Settings', async ({page}) => {
    const state = agentSeed()
    for (let i = 0; i < 12; i++) {
      state.notifications.push({id:'order-' + i, userId:'ops', kind:'order', orderId:'REQ-1041',
        message:'PO-1041 has shipped.', createdAt:'2026-12-08T17:00:00Z', read:false})
    }
    await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed)), state)
    await open(page, './dashboard.html#' + path)
    const draft = page.locator('.composer-card').getByRole('textbox')
    await draft.fill('Draft to keep')
    const frame = page.locator('#root')
    const bell = page.locator('.bell-button')
    await bell.tap()
    await expect(page.locator('.notice-copy')).toHaveCount(12)
    await expect(frame).toHaveCSS('display', 'contents')
    for (const height of [690,844]) {
      await page.setViewportSize({width:390,height})
      await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight))
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      const last = (await page.locator('.notice-list article').last().boundingBox())!
      expect(last.y + last.height).toBeLessThanOrEqual(height - 34)
      await expect(bell).toBeInViewport({ratio:1})
    }
    await bell.tap()
    await expect(frame).toHaveCSS('position','fixed')
    await page.locator('.mobile-toggle').tap()
    await page.locator('.rail-profile').tap()
    await page.getByRole('menuitem',{name:'Settings',exact:true}).tap()
    await page.getByRole('button',{name:'Security & access',exact:true}).tap()
    await expect(frame).toHaveCSS('display','contents')
    await page.setViewportSize({width:390,height:440})
    await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight))
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await page.getByRole('button',{name:'Close settings'}).tap()
    await page.locator('.menu-close').tap()
    await expect(frame).toHaveCSS('position','fixed')
    await fillsScreen(page,'.workspace')
    await expect(draft).toBeInViewport({ratio:1})
    expect(await draft.evaluate(el => el instanceof HTMLTextAreaElement ? el.value : el.textContent)).toContain('Draft to keep')
  })

  test(path + ' keeps a single inset when the keyboard covers the home indicator', async ({page}) => {
    if (path === 'agent') await useAgent(page)
    await open(page,'./dashboard.html#' + path)
    await fillsScreen(page,'.workspace')
    const card = page.locator('.composer-card')
    const bottom = () => card.evaluate(node => node.getBoundingClientRect().bottom)
    const padding = await page.locator('.work-body').evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--page-padding-y')))
    await expect.poll(bottom).toBeCloseTo(844 - 34 - padding,0)
    await card.getByRole('textbox').tap()
    for (const [height,offsetTop] of [[389,20],[844,0]]) {
      await page.evaluate(({height,offsetTop}) => {
        const viewport = window.visualViewport!
        Object.defineProperties(viewport,{height:{value:height,configurable:true},offsetTop:{value:offsetTop,configurable:true}})
        viewport.dispatchEvent(new Event('resize'))
      },{height,offsetTop})
      await expect.poll(bottom).toBeCloseTo(height + offsetTop - padding - (height === 844 ? 34 : 0),0)
    }
  })

  test(path + ' pins the composer as the keyboard pans, resizes and closes', async ({page}) => {
    if (path === 'agent') await useAgent(page)
    await page.emulateMedia({reducedMotion:'no-preference'})
    await open(page,'./dashboard.html#' + path)
    const card = page.locator('.composer-card')
    const field = card.getByRole('textbox')
    await field.tap()
    await field.fill('One\nTwo\nThree\nFour\nFive\nSix\nSeven')
    const frames = await card.evaluate(async node => {
      const viewport = window.visualViewport!
      const pane = node.closest<HTMLElement>('.work-body')!
      const padding = parseFloat(getComputedStyle(pane).getPropertyValue('--page-padding-y'))
      const samples = []
      const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      // Keep the CSS viewport at 844px. Safari can pan just the visual
      // viewport, report a fractional scale and leave a stale offset on blur.
      for (const [height,offsetTop] of [[510,0],[390,70],[390,454],[390,20],[320,0],[410,10],[844,24],[844,0]]) {
        Object.defineProperties(viewport,{
          height:{value:height,configurable:true}, offsetTop:{value:offsetTop,configurable:true},
          scale:{value:.9999999,configurable:true},
        })
        // The final resize may already have fired before the keyboard settles.
        if (height === 844 && offsetTop) (document.activeElement as HTMLElement).blur()
        else viewport.dispatchEvent(new Event(height === 390 ? 'scroll' : 'resize'))
        await paint()
        const top = Math.min(offsetTop,844-height)
        samples.push({
          top:pane.getBoundingClientRect().top - top,
          gap:Math.round(height + top - node.getBoundingClientRect().bottom) - padding,
          page:window.scrollY,
          outer:node.closest('.primary-scroll')!.scrollTop,
        })
      }
      return samples
    })
    expect(frames).toEqual([0,0,0,0,0,0,34,34].map(gap => ({top:0,gap,page:0,outer:0})))
  })

  test(path + ' restores the header after stale or missing keyboard events', async ({page}) => {
    if (path === 'agent') await useAgent(page)
    await page.clock.install({time:new Date('2026-01-01T12:00:00Z')})
    await open(page,'./dashboard.html#' + path)
    await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
    const field = page.locator('.composer-card').getByRole('textbox')
    const header = page.locator('.topbar')
    const initial = await header.boundingBox()
    const resize = (height:number, offsetTop:number, notify = true) => page.evaluate(({height,offsetTop,notify}) => {
      const viewport = window.visualViewport!
      Object.defineProperties(viewport,{height:{value:height,configurable:true},offsetTop:{value:offsetTop,configurable:true}})
      if (notify) viewport.dispatchEvent(new Event('resize'))
    },{height,offsetTop,notify})

    await field.tap()
    await resize(544,300)
    await page.clock.runFor(550)
    expect(await header.boundingBox()).toMatchObject({y:300})
    // The Done button can blur the field while WebKit still reports the
    // keyboard's last height and pan, including in a late resize event.
    await field.blur()
    await page.clock.runFor(17)
    expect(await header.boundingBox()).toEqual(initial)
    await resize(564,280)
    await page.clock.runFor(550)
    await fillsScreen(page,'.work-body')
    expect(await header.boundingBox()).toEqual(initial)

    // Dismissing only the keyboard may leave focus in the editor and finish
    // the viewport animation silently after the last resize.
    await field.tap()
    await page.clock.runFor(550)
    expect(await header.boundingBox()).toMatchObject({y:280})
    await resize(644,200)
    await page.clock.runFor(160)
    await resize(844,24,false)
    await page.clock.runFor(32)
    await expect(field).toBeFocused()
    await fillsScreen(page,'.work-body')
    expect(await header.boundingBox()).toEqual(initial)
    await page.clock.resume()
    await page.locator('.mobile-toggle').tap()
    await expect(page.locator('.menu-close')).toBeInViewport({ratio:1})
  })

  test(path + ' keeps Send visible on a wide phone in landscape', async ({page}) => {
    if (path === 'agent') await useAgent(page)
    await page.setViewportSize({width:844,height:390})
    await open(page,'./dashboard.html#' + path)
    const card = page.locator('.composer-card')
    const field = card.getByRole('textbox')
    await field.tap()
    await field.fill('A multiline\nlandscape draft')
    const bottom = () => card.evaluate(el => el.getBoundingClientRect().bottom)
    const closed = await bottom()
    const gap = await card.evaluate(el => {
      const style = getComputedStyle(el.closest('.work-body')!)
      return parseFloat(style.getPropertyValue('--page-padding-y')) + parseFloat(style.borderBottomWidth)
    })
    for (const [height,offsetTop] of [[195,23],[160,0],[390,0]]) {
      await page.evaluate(({height,offsetTop}) => {
        const viewport = window.visualViewport!
        Object.defineProperties(viewport,{height:{value:height,configurable:true},offsetTop:{value:offsetTop,configurable:true}})
        viewport.dispatchEvent(new Event('resize'))
      },{height,offsetTop})
      await expect.poll(bottom).toBeCloseTo(height === 390 ? closed : height + offsetTop - gap,0)
      await expect(card.getByRole('button',{name:'Send message'})).toBeInViewport({ratio:1})
      await expect(field).toBeFocused()
    }
  })
}
