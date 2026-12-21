import { expect, test, type Locator, type WebSocketRoute } from '@playwright/test'
import { createSeed } from '../src/core/seed'
import type { MailHeader } from '../src/core/messages'

for (const mobile of [false,true]) {
  test.describe((mobile ? 'Mobile' : 'Desktop') + ' connected Relay', () => {
    test.use({hasTouch:mobile, viewport:mobile ? {width:360,height:710} : {width:1260,height:820}})
    test('only the chosen email shortcut sends, and failed sends keep the draft and caret', async ({page}) => {
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','admin'))
      const sent:string[] = []
      const uploads:unknown[] = []
      const email = 'admin@shop.example'
      await page.route('**/api/mail/**', route => {
        const req = route.request()
        switch (new URL(req.url()).pathname) {
          case '/api/mail/history':
            return route.fulfill({json:{userId:'admin',email,items:[]}})
          case '/api/mail/status':
            return route.fulfill({json:{userId:'admin',email,recipient:'alex@shop.example',connected:'google',providers:['google']}})
          case '/api/mail/send':
            if (req.postDataJSON().attachments) uploads.push(req.postDataJSON().attachments)
            if (req.postDataJSON().subject === 'Fail') return route.fulfill({status:409})
            sent.push(req.postDataJSON().body)
            return route.fulfill({status:202})
          default: return route.abort()
        }
      })
      await page.goto('./dashboard.html#relay/with/ops')
      const emailTab = page.getByRole('button',{name:'Email',exact:true})
      if (mobile) await emailTab.tap()
      else await emailTab.click()
      await expect(page.getByText('From ' + email)).toBeVisible()
      const subject = page.getByLabel('Subject')
      const body = page.getByLabel('Email body')
      // Simulate the profile changing its setting in another dashboard tab.
      const setKey = (value:string) => page.evaluate(value => {
        const key = 'codename.bindings.v1.admin'
        const raw = JSON.stringify({email:value})
        localStorage.setItem(key,raw)
        window.dispatchEvent(new StorageEvent('storage',{key, newValue:raw, storageArea:localStorage}))
      },value)
      const send = page.getByRole('button',{name:'Send email'})
      await expect(send).toBeDisabled()
      await expect(send).toHaveText('')
      await expect(send.locator('svg')).toBeVisible()
      await expect(send).toHaveCSS('border-radius','50%')
      const emoji = await page.locator('.email-tools .emoji-button').boundingBox()
      expect(await send.boundingBox()).toMatchObject({width:emoji!.width, height:emoji!.height, y:emoji!.y})
      const attach = page.getByRole('button',{name:'Attach files'})
      const tools = page.locator('.email-tools')
      await expect(tools.locator('button + .composer-divider + .emoji-button')).toBeVisible()
      await expect(page.getByRole('button',{name:/Disconnect|Connect Google|Connect Microsoft/})).toHaveCount(0)
      await expect(tools.locator('small')).toHaveCount(0)
      await expect(page.locator('.thread-email')).not.toContainText(/Google Workspace|Microsoft/)
      expect((await send.boundingBox())!.x).toBeGreaterThan(emoji!.x + emoji!.width)
      const clip = (await attach.boundingBox())!
      expect(clip.x).toBeLessThan(emoji!.x)
      expect(clip.y).toBe(emoji!.y)
      await setKey('invalid')
      await expect(send).not.toHaveAttribute('aria-keyshortcuts')
      await subject.fill('Test')
      await body.fill('Draft')
      await expect(send).toBeEnabled()
      await send.focus()
      await expect(send).toBeFocused()
      await body.press('Enter')
      await expect(body).toHaveValue('Draft\n')
      const mac = await page.evaluate(() => /^(Mac|iPhone|iPad|iPod)/i.test(navigator.platform))
      for (const key of [mac ? 'Meta+Enter' : 'Control+Enter','Enter']) {
        await setKey(key === 'Enter' ? key : 'Mod+Enter')
        await expect(send).toHaveAttribute('aria-keyshortcuts',key)
        await expect(body).toHaveAttribute('enterkeyhint',key === 'Enter' ? 'send' : 'enter')
        await subject.fill('Test')
        await body.fill(key)
        // The other platform's primary modifier must never send the draft.
        await body.press(mac ? 'Control+Enter' : 'Meta+Enter')
        await expect(body).toBeFocused()
        expect(sent).not.toContain(key)
        await body.fill(key)
        await body.press(key === 'Enter' ? 'Shift+Enter' : 'Enter')
        await page.keyboard.type('line')
        await expect(body).toHaveValue(key + '\nline')
        await body.press(key)
        await expect(body).toHaveValue('')
        await expect(body).not.toBeFocused()
        expect(sent.at(-1)).toBe(key + '\nline')
      }
      const choose = page.waitForEvent('filechooser')
      if (mobile) await attach.tap()
      else await attach.press('Enter')
      const file = {name:'design.csv',mimeType:'text/csv',buffer:Buffer.from('sample')}
      await (await choose).setFiles([file,{...file,name:'remove.csv'}])
      await page.getByRole('button',{name:'Remove remove.csv'}).click()
      const remove = page.getByRole('button',{name:'Remove design.csv'})
      await expect(remove).toBeVisible()
      await tools.locator('input[type=file]').setInputFiles({...file,buffer:Buffer.alloc(2 * 1024 * 1024)})
      await expect(page.getByRole('alert')).toContainText('2 MiB')
      await subject.fill('Fail')
      await body.fill('Unsent')
      await body.press('Enter')
      await expect(page.getByRole('alert')).toContainText('workspace administrator')
      await expect(body).toHaveValue('Unsent')
      await expect(body).toBeFocused()
      expect(sent).toHaveLength(2)
      await expect(remove).toBeVisible()
      await subject.fill('Retry')
      await send.click()
      await expect(remove).toHaveCount(0)
      const payload = [{name:file.name,content:file.buffer.toString('base64')}]
      expect(uploads).toEqual([payload,payload])
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(file.name)
    })

    test('To reserves its first pill row and only requests Relay suggestions', async ({page}) => {
      await page.addInitScript(() => sessionStorage.setItem('forgeworks.session.user.v1','finance'))
      const account = {userId:'finance',email:'kyle@shop.example'}
      await page.route('**/api/mail/**', route => {
        switch (new URL(route.request().url()).pathname) {
          case '/api/mail/history': return route.fulfill({json:{...account,items:[]}})
          case '/api/mail/status': return route.fulfill({json:{...account,providers:['google'],
            connected:'google',directory:{ops:'alex@shop.example'}}})
          default: return route.abort()
        }
      })
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#relay/compose')
      await expect(page.getByText('From ' + account.email)).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const to = page.getByRole('combobox',{name:'To',exact:true})
      await expect(to).toHaveAttribute('type','text')
      await expect(to).toHaveAttribute('inputmode','text')
      await expect(to).toHaveAttribute('autocomplete','off')
      await expect(to).toHaveAttribute('autocorrect','off')
      const pills = page.locator('.recipient-pill')
      const use = (element:Locator) => mobile ? element.tap() : element.click()
      const geometry = () => page.locator('.recipient-row').evaluate(row => {
        const subject = row.nextElementSibling!.getBoundingClientRect()
        const input = row.querySelector('input')!.getBoundingClientRect()
        return {height:row.getBoundingClientRect().height, input:input.top, subject:subject.top}
      })
      for (const density of ['standard','compact']) {
        await page.evaluate(value => document.documentElement.dataset.density = value, density)
        const empty = await geometry()
        await use(to)
        await to.fill('Alex')
        await use(page.getByRole('option',{name:/Alex Morgan/}))
        await expect(pills).toHaveText(['Alex Morgan'])
        await expect.poll(geometry).toEqual(empty)
        await to.fill('one@example.org, two@example.org, three@example.org, four@example.org, five@example.org,')
        await expect(pills).toHaveCount(6)
        expect((await geometry()).height).toBeGreaterThan(empty.height)
        for (let n=0;n<5;n++) await to.press('Backspace')
        await expect(pills).toHaveCount(1)
        await expect.poll(geometry).toEqual(empty)
        await use(pills.first().locator('span'))
        await expect(pills).toHaveCount(1)
        await use(pills.first().getByRole('button'))
        await expect(pills).toHaveCount(0)
        await expect.poll(geometry).toEqual(empty)
      }
    })

    test('an empty email view opens a draft and adds its own subject row after sending', async ({page}) => {
      const state = createSeed()
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(seed)), state)
      const account = {userId:'ops',email:'alex@shop.example'}
      await page.route('**/api/mail/**',route => {
        switch (new URL(route.request().url()).pathname) {
          case '/api/mail/history': return route.fulfill({json:{...account,items:[]}})
          case '/api/mail/status': return route.fulfill({json:{...account,recipient:'kyle@shop.example',connected:'google',providers:['google']}})
          case '/api/mail/send': return route.fulfill({status:202})
          default: return route.abort()
        }
      })
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto('./dashboard.html#relay')
      const row = page.locator('.message-contact').filter({hasText:'Kyle McCarthy'})
      const use = (name:string) => {
        const button = page.getByRole('button',{name,exact:true})
        return mobile ? button.tap() : button.click()
      }
      await expect(row).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      if (mobile) await row.tap()
      else await row.click()
      await use('Email')
      await expect(page.getByText('From ' + account.email)).toBeVisible()
      await expect(page.getByRole('log')).toHaveText('')
      await expect(page.locator('.recipient-pill')).toHaveText('Kyle McCarthy')
      await page.getByLabel('Subject').fill('Order')
      await page.getByLabel('Email body').fill('Received the parts')
      await use('Send email')
      await expect(page.getByText('Your email provider accepted the message.')).toBeVisible()
      if (mobile) await use('Back to Relay')
      await expect(row).toHaveCount(0)
      await expect(page.locator('.message-contact strong')).toHaveText(['Order'])
      await expect(page.locator('.contact-snippet')).toHaveText('You: Received the parts')
    })

    test('a non-admin can compose, edit and send one mixed recipient list', async ({page}) => {
      const click = (item:Locator) => mobile ? item.tap() : item.click()
      const email = 'alex@shop.example'
      const deliveries:unknown[] = []
      const state = createSeed()
      state.accent = mobile ? '#ff7800' : 'Indigo'
      await page.emulateMedia({colorScheme: mobile ? 'dark' : 'light'})
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(data)), state)
      await page.route('**/api/mail/**', route => {
        const req = route.request()
        switch (new URL(req.url()).pathname) {
          case '/api/mail/history':
            return route.fulfill({json:{userId:'ops',email,items:[
              {id:'one',from:'supplier@vendor.example',recipients:[email],subject:'Parts',createdAt:new Date().toISOString()},
              {id:'two',from:email,recipients:['sales@vendor.example'],subject:'Offer',createdAt:new Date().toISOString()},
            ]}})
          case '/api/mail/status':
            return route.fulfill({json:{userId:'ops',email,contacts:['contact@company.example','KYLE@shop.example'],directory:{finance:'kyle@shop.example',admin:'kevin@shop.example'},
              connected:'google',providers:['google']}})
          case '/api/mail/send':
            deliveries.push(req.postDataJSON())
            return route.fulfill({status:202})
          default: return route.abort()
        }
      })
      await page.goto('./dashboard.html#relay')
      await click(page.getByRole('button',{name:'New',exact:true}))
      await expect(page.getByText('From ' + email)).toBeVisible()
      const to = page.getByRole('combobox',{name:'To',exact:true})
      const options = page.getByRole('listbox',{name:'Recipient suggestions'}).getByRole('option')
      const send = page.getByRole('button',{name:'Send email'})
      await to.fill('company')
      await expect(options).toHaveText(['contact@company.example'])
      await to.fill('vendor')
      await expect(options).toHaveCount(2)
      await to.press('ArrowDown')
      await to.press('ArrowDown')
      await to.press('ArrowUp')
      await expect(options.first()).toHaveAttribute('aria-selected','true')
      await to.press('Enter')
      await to.fill('KYLE@SHOP.EXAMPLE')
      await to.press('Enter')
      await to.fill('kyle@shop.example, new@client.example,')
      await expect(page.locator('.recipient-pill')).toHaveText(['sales@vendor.example','Kyle McCarthy','new@client.example'])
      if (!mobile) await page.locator('.recipient-pill').first().hover()
      await click(page.getByRole('button',{name:'Remove sales@vendor.example'}))
      await to.fill('suppl')
      await click(options.first())
      await page.getByLabel('Subject').fill('Order')
      await page.getByLabel('Email body').fill('Hello')
      await to.fill('bad..address@example.org')
      await to.press('Enter')
      await expect(page.getByRole('alert')).toContainText('valid email')
      await expect(send).toBeDisabled()
      const icon = send.locator('svg')
      const muted = mobile ? 'rgb(172, 173, 176)' : 'rgb(82, 82, 87)'
      await expect(icon).toHaveCSS('color',muted)
      await to.fill('')
      await expect(send).toBeEnabled()
      await expect(icon).toHaveCSS('color',muted)
      await click(send)
      await expect(page.getByText('Your email provider accepted the message.')).toBeVisible()
      expect(deliveries).toEqual([{userId:'ops',subject:'Order',body:'Hello',recipients:[
        {recipientId:'finance'},{to:'new@client.example'},{to:'supplier@vendor.example'},
      ]}])
      await expect(page.locator('.recipient-pill')).toHaveCount(0)
      await to.fill('new@client')
      await expect(options).toHaveText(['new@client.example'])
      await to.press('Escape')
      await to.fill('')
      await click(page.getByRole('button',{name:'Back to Relay'}))
      await click(page.locator('.message-contact').filter({hasText:'Kyle McCarthy'}))
      await click(page.getByRole('button',{name:'Email',exact:true}))
      if (!mobile) await page.locator('.recipient-pill').filter({hasText:'Kyle McCarthy'}).hover()
      await click(page.getByRole('button',{name:'Remove Kyle McCarthy'}))
      await page.getByLabel('Subject').fill('Replacement')
      await page.getByLabel('Email body').fill('Private')
      await expect(send).toBeDisabled()
      await to.fill('other@client.example')
      await to.press('Tab')
      await expect(page.locator('.recipient-pill')).toHaveText(['other@client.example'])
      await click(send)
      await expect(page.getByText('Your email provider accepted the message.')).toBeVisible()
      expect(deliveries[1]).toEqual({userId:'ops',subject:'Replacement',body:'Private',to:'other@client.example'})
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/client.example|vendor.example/)
    })

    test('filters by channel and opens the newest email with a workspace member', async ({page}) => {
      const use = (item:Locator) => mobile ? item.tap() : item.click()
      const seed = createSeed()
      seed.notifications.push({id:'chat-1',kind:'chat',userId:'admin',senderId:'ops',read:false,
        message:'Cut plan ready',createdAt:'2026-12-03T09:00:00Z'})
      await page.addInitScript(state => {
        localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(state))
        sessionStorage.setItem('forgeworks.session.user.v1','admin')
      },seed)
      const email = 'admin@shop.example'
      const from = 'alex@shop.example'
      const account = {userId:'admin',email,directory:{ops:from},searchable:true}
      await page.route('**/api/mail/**',route => {
        switch (new URL(route.request().url()).pathname) {
          case '/api/mail/status': return route.fulfill({json:{...account,connected:'google',providers:['google']}})
          case '/api/mail/search': {
            const query = new URLSearchParams(route.request().postData()!).get('q')
            return route.fulfill({json:{...account,items:query === from ? [
              {id:'5',from,recipients:[email],createdAt:'2026-01-01T10:00:00Z',subject:'Older order'},
            ] : []}})
          }
          case '/api/mail/history': return route.fulfill({json:{...account,items:[
            {id:'1',threadId:'a',from,recipients:[email],unread:true,createdAt:'2026-12-02T11:00:00Z',subject:'Parts',body:'List'},
            {id:'2',threadId:'b',from:email,recipients:[from],createdAt:'2026-12-04T11:00:00Z',subject:'Order',body:'Quote'},
            {id:'3',threadId:'b',from,recipients:[email],unread:true,createdAt:'2026-12-05T11:00:00Z',subject:'Re: Order',body:'Invoice received'},
            {id:'4',from:'other@shop.example',recipients:[email],unread:true,createdAt:'2026-12-06T11:00:00Z',subject:'',body:'Other'},
          ]}})
          default: return route.abort()
        }
      })
      await page.goto('./dashboard.html#relay')
      const filter = page.getByRole('combobox',{name:'Filter conversations'})
      const options = filter.locator('option')
      const titles = page.locator('.message-contact strong')
      const button = (name:string) => page.getByRole('button',{name,exact:true})
      await expect(titles.first()).toHaveText('(No subject)')
      await expect(options).toHaveText(['All (4 unread)','Chat (1 unread)','Email (3 unread)'])
      await filter.selectOption('Chat')
      await expect(titles).toHaveText(['Alex Morgan','Kyle McCarthy'])
      await use(titles.first())
      await use(button('Email'))
      await expect(page.locator('.thread-title h2')).toHaveText('Re: Order')
      await expect(page.locator('.mail-body')).toHaveText(['Quote','Invoice received'])
      await expect(page.locator('.recipient-pill')).toHaveText('Alex Morgan')
      if (mobile) await use(button('Back to Relay'))
      await expect(titles).toHaveText(['Re: Order','Parts','Older order'])
      await use(titles.last())
      await expect(page.locator('.thread-title h2')).toHaveText('Older order')
      if (mobile) await use(button('Back to Relay'))
      const token = button('Clear filter for Alex Morgan')
      await expect(token).toBeInViewport({ratio:1})
      expect(await token.locator('span').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await use(token)
      await expect(titles).toHaveText(['(No subject)','Re: Order','Parts','Older order'])
      if (!mobile) await expect(page.locator('.thread-title h2')).toHaveText('Older order')
      await expect(filter).toHaveValue('Email')
      await expect(options).toHaveText(['All (2 unread)','Chat (0 unread)','Email (2 unread)'])
      await use(button('Mark all as read'))
      await expect(button('Mark all as read')).toBeDisabled()
      await expect(options).toHaveText(['All (0 unread)','Chat (0 unread)','Email (0 unread)'])
    })

    test('keeps chat and email histories separate while navigating mixed search results', async ({page}) => {
      const click = (item:Locator) => mobile ? item.tap() : item.click()
      const seed = createSeed()
      const email = 'admin@shop.example'
      const from = 'alex@shop.example'
      seed.users.find(user => user.id === 'ops')!.email = from
      seed.notifications.push({id:'chat-cut',kind:'chat',userId:'admin',senderId:'ops',read:true,
        message:'Cut plan ready',createdAt:'2026-12-03T09:00:00Z'})
      await page.addInitScript(state => {
        localStorage.setItem('forgeworks.procurement.v1', JSON.stringify(state))
        sessionStorage.setItem('forgeworks.session.user.v1','admin')
      },seed)
      await page.route('**/api/mail/**', route => {
        const account = {userId:'admin',email}
        switch (new URL(route.request().url()).pathname) {
          case '/api/mail/status': return route.fulfill({json:{...account,connected:'google',providers:['google']}})
          case '/api/mail/history': return route.fulfill({json:{...account,items:[
            {id:'one',from,recipients:[email],createdAt:'2026-12-02T11:00:00Z',subject:'Quarterly order',body:'Laser cut titanium'},
            {id:'two',from,recipients:[email],createdAt:'2026-12-04T11:00:00Z',subject:'Follow up',body:'Invoice received'},
          ]}})
          default: return route.abort()
        }
      })
      await page.goto('./dashboard.html#relay')
      const contact = page.locator('.message-contact').filter({hasText:'Alex Morgan'})
      await expect(contact).toContainText('Cut plan ready')
      await expect(page.locator('.message-contact').filter({hasText:'Follow up'})).toContainText('Invoice received')
      await click(page.getByRole('button',{name:'New',exact:true}))
      await click(page.getByRole('button',{name:'Chat',exact:true}))
      const to = page.getByRole('combobox',{name:'To',exact:true})
      await to.fill('Alex Morgan')
      await to.press('ArrowDown')
      await to.press('Enter')
      await expect(page.getByRole('log')).toContainText('Cut plan ready')
      await click(page.getByRole('button',{name:'Back to Relay'}))
      await page.getByRole('combobox',{name:'Search Relay'}).fill('titanium')
      const order = page.locator('.message-contact').filter({hasText:'Quarterly order'})
      await expect(order).toContainText('Laser cut titanium')
      await click(order)
      const conversation = page.getByRole('log')
      await expect(conversation).toContainText('Quarterly order')
      await expect(conversation).not.toContainText('Cut plan ready')
      await page.getByLabel('Subject').fill('Draft subject')
      await click(page.getByRole('button',{name:'Chat',exact:true}))
      await expect(conversation).toContainText('Cut plan ready')
      await expect(conversation.locator('.mail-body')).toHaveCount(0)
      await click(page.getByRole('button',{name:'Search thread'}))
      await page.getByRole('searchbox',{name:'Search thread'}).fill('cut')
      await expect(conversation.locator('mark[data-active=true]')).toHaveText('Cut')
      await click(page.getByRole('button',{name:'Previous match'}))
      await expect(conversation.locator('.mail-body mark[data-active=true]')).toHaveText('cut')
      await expect(conversation).not.toContainText('Cut plan ready')
      await click(page.getByRole('button',{name:'Close search'}))
      await expect(page.getByLabel('Subject')).toHaveValue('Draft subject')
    })

    test('ranks a private mailbox, refreshes on change and clears it on revocation', async ({page}) => {
      const click = (item:Locator) => mobile ? item.tap() : item.click()
      const seed = createSeed()
      seed.users.find(user => user.id === 'ops')!.email = 'alex@shop.example'
      await page.addInitScript(state => {
        localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(state))
        sessionStorage.setItem('forgeworks.session.user.v1','admin')
      },seed)
      const email = 'admin@shop.example'
      const items:MailHeader[] = [
        {id:'one',threadId:'vendor',from:'tools@vendor.example',recipients:['alex@shop.example',email,'SALES@vendor.example'],
          createdAt:'2026-12-02T11:00:00Z',subject:'Quarterly order',body:'Laser cut titanium <b>work</b>'},
        {id:'two',threadId:'vendor',from:email,recipients:['TOOLS@vendor.example'],createdAt:'2026-12-03T12:00:00Z',subject:'Follow up'},
      ]
      const searches:string[] = []
      const deliveries:unknown[] = []
      let socket:WebSocketRoute | undefined
      let revoked = false
      let reads = 0
      await page.routeWebSocket('**/api/mail/events?*', ws => { socket = ws })
      // Intercept the entire mail namespace, including unknown requests.
      await page.route('**/api/mail/**', route => {
        const req = route.request()
        const url = new URL(req.url())
        if (revoked) return route.fulfill({status:403})
        switch (url.pathname) {
          case '/api/mail/history':
            reads++
            return route.fulfill({json:{userId:'admin',email,realtime:true,searchable:true,items}})
          case '/api/mail/search':
            expect(req.method()).toBe('POST')
            expect(url.search).toBe('')
            searches.push(new URLSearchParams(req.postData() ?? '').get('q')!)
            return route.fulfill({json:{userId:'admin',email,items:[{
              id:'three',from:'records@shop.example',recipients:null,subject:'Earlier work',
              body:'Archived order Saturn',createdAt:'2024-01-02T10:00:00Z',
            }]}})
          case '/api/mail/status':
            return route.fulfill({json:{userId:'admin',email,connected:'google',providers:['google']}})
          case '/api/mail/send':
            deliveries.push(req.postDataJSON())
            return route.fulfill({status:202})
          default: return route.abort()
        }
      })
      await page.goto('./dashboard.html#relay')
      const input = page.getByRole('combobox',{name:'Search Relay'})
      const contact = (name:string) => page.locator('.message-contact').filter({hasText:name})
      await expect(contact('Follow up')).toBeVisible()
      await expect(contact('Follow up').locator('.contact-snippet')).toHaveText('tools@vendor.example')
      await input.fill('archived order')
      await expect(contact('Earlier work')).toBeVisible()
      expect(searches).toEqual(['archived order'])
      await input.fill('titanium')
      await expect(contact('Follow up')).toContainText('Laser cut titanium <b>work</b>')
      await input.fill('')
      await expect.poll(() => !!socket).toBe(true)
      items.push({id:'four',from:'updates@shop.example',subject:'New arrival',
        recipients:[email],createdAt:'2026-12-04T09:07:00Z'})
      const start = reads
      socket!.send('invalid')
      for (let i=0;i<4;i++) socket!.send(JSON.stringify({type:'mail.changed'}))
      await expect(contact('New arrival')).toBeVisible()
      expect(reads).toBe(start + 1)
      await input.fill('@vndr')
      await expect(page.getByRole('listbox',{name:'Relay suggestions'}).getByRole('option')).toHaveCount(2)
      await input.press('ArrowDown')
      await input.press('Tab')
      const bell = page.locator('.bell-button')
      if (!mobile) await click(bell)
      await click(contact('Follow up'))
      const log = page.getByRole('log')
      if (!mobile) {
        await expect(log).toBeVisible()
        await expect(bell).toHaveAttribute('aria-expanded','true')
        await expect(page.locator('#notification-panel')).toBeInViewport()
        await click(bell)
      }
      await expect(log.locator('p:not(.mail-body)')).toHaveText(['Quarterly order','Follow up'])
      await expect(log.locator('b')).toHaveCount(0)
      await expect(page.getByRole('button',{name:'Add member'})).toHaveCount(0)
      await click(page.getByRole('button',{name:'Search thread'}))
      const find = page.getByRole('searchbox',{name:'Search thread'})
      await find.fill('titanium')
      await expect(log.locator('.mail-body mark')).toHaveText('titanium')
      await find.fill('quarterly')
      await expect(log.locator('mark')).toHaveText('Quarterly')
      await click(page.getByRole('button',{name:'Close search'}))
      await click(page.getByRole('button',{name:'Email',exact:true}))
      await expect(page.getByText('From ' + email)).toBeVisible()
      await expect(page.locator('.thread-email').getByRole('button',{name:'Remove tools@vendor.example'})).toBeVisible()
      const subject = page.getByLabel('Subject')
      const body = page.getByLabel('Email body')
      await subject.fill('Friday')
      await body.fill('Local')
      await body.press('Enter')
      await page.keyboard.type('test')
      await expect(body).toHaveValue('Local\ntest')
      await expect(body).toBeFocused()
      await subject.press('Enter')
      await expect(subject).toBeFocused()
      await subject.press('Tab')
      await expect(body).toBeFocused()
      await expect(body).toHaveCSS('outline-style','solid')
      await expect(page.locator('.thread-email')).toHaveCSS('outline-style','none')
      expect(deliveries).toEqual([])
      await click(page.getByRole('button',{name:'Send email'}))
      await expect(log.locator('.mail-body').last()).toHaveText('Local test')
      await expect(body).not.toBeFocused()
      await expect(body).toHaveValue('')
      if (mobile) await expect.poll(() => log.evaluate(node => Math.abs(node.getBoundingClientRect().bottom -
        node.querySelector('.thread-history')!.getBoundingClientRect().bottom))).toBeLessThan(2)
      expect(deliveries).toEqual([{userId:'admin',subject:'Friday',body:'Local\ntest',to:'tools@vendor.example'}])
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/vendor\.example|titanium|archived order/i)
      revoked = true
      await socket!.close({code:1008,reason:'Session expired'})
      await expect(page.getByText('Message unavailable')).toBeVisible()
      await expect(log).toHaveCount(0)
    })
  })
}
