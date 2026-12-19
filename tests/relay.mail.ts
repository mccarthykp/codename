import { expect, test, type Locator, type WebSocketRoute } from '@playwright/test'
import { createSeed } from '../src/core/seed'
import type { MailHeader } from '../src/core/messages'

for (const mobile of [false,true]) {
  test.describe((mobile ? 'Mobile' : 'Desktop') + ' connected Relay', () => {
    test.use({hasTouch:mobile, viewport:mobile ? {width:360,height:710} : {width:1260,height:820}})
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
        {id:'one',from:'tools@vendor.example',recipients:['alex@shop.example',email,'SALES@vendor.example'],
          createdAt:'2026-12-02T11:00:00Z',subject:'Quarterly order',body:'Laser cut titanium <b>work</b>'},
        {id:'two',from:email,recipients:['TOOLS@vendor.example'],createdAt:'2026-12-03T12:00:00Z',subject:'Follow up'},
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
            return route.fulfill({json:{userId:'admin',email,connected:'google',external:true,providers:['google']}})
          case '/api/mail/send':
            deliveries.push(req.postDataJSON())
            return route.fulfill({status:202})
          default: return route.abort()
        }
      })
      await page.goto('./dashboard.html#relay')
      const input = page.getByRole('combobox',{name:'Search Relay'})
      const contact = (name:string) => page.locator('.message-contact').filter({hasText:name})
      await expect(contact('sales@vendor.example')).toBeVisible()
      await input.fill('archived order')
      await expect(contact('records@shop.example')).toBeVisible()
      expect(searches).toEqual(['archived order'])
      await input.fill('titanium')
      await expect(contact('Alex Morgan')).toContainText('Laser cut titanium <b>work</b>')
      await input.fill('')
      await expect.poll(() => !!socket).toBe(true)
      items.push({id:'four',from:'updates@shop.example',subject:'New arrival',
        recipients:[email],createdAt:'2026-12-04T09:07:00Z'})
      const start = reads
      socket!.send('invalid')
      for (let i=0;i<4;i++) socket!.send(JSON.stringify({type:'mail.changed'}))
      await expect(contact('updates@shop.example')).toBeVisible()
      expect(reads).toBe(start + 1)
      await input.fill('@vndr')
      await expect(page.getByRole('listbox',{name:'Relay suggestions'}).getByRole('option')).toHaveCount(2)
      await input.press('ArrowDown')
      await input.press('Tab')
      await click(contact('tools@vendor.example'))
      const log = page.getByRole('log')
      await expect(log.locator('p:not(.mail-body)')).toHaveText(['Quarterly order','Follow up'])
      await expect(log.locator('b')).toHaveCount(0)
      await click(page.getByRole('button',{name:'Email',exact:true}))
      await expect(page.getByText('From ' + email)).toBeVisible()
      await expect(page.getByRole('textbox',{name:'To',exact:true})).toHaveValue('tools@vendor.example')
      await page.getByLabel('Subject').fill('Friday')
      await page.getByLabel('Email body').fill('Local test')
      await click(page.getByRole('button',{name:'Send email'}))
      await expect(log.locator('.mail-body').last()).toHaveText('Local test')
      expect(deliveries).toEqual([{userId:'admin',subject:'Friday',body:'Local test',to:'tools@vendor.example'}])
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/vendor\.example|titanium|archived order/i)
      revoked = true
      await socket!.close({code:1008,reason:'Session expired'})
      await expect(page.getByText('Message unavailable')).toBeVisible()
      await expect(log).toHaveCount(0)
    })
  })
}
