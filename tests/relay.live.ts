import {expect, type Page} from '@playwright/test'
import {test} from './relayServer'
import {openSettings} from './settings'
import {createSeed} from '../apps/web/src/core/seed'
import {randomUUID} from 'node:crypto'

async function login(page:Page, url:string, name:string) {
  await page.goto(url)
  await page.getByRole('button',{name}).click()
  await expect(page.locator('.message-contact').first()).toBeVisible()
}

test('desktop and mobile exchange durable chat, files, read state and reactions over isolated sessions', async ({browser,page,baseURL}) => {
  const phone = await browser.newPage({viewport:{width:360,height:740},hasTouch:true,colorScheme:'dark'})
  const marker = 'Dispatch ' + randomUUID()
  const fileReads:string[] = []
  phone.on('request', r => { if (r.url().includes('/api/relay/files/')) fileReads.push(r.url()) })
  const sender = phone.locator('.message-contact').filter({has:phone.locator('strong',{hasText:/^Alex Morgan$/})})
  try {
    const [ws] = await Promise.all([
      phone.waitForEvent('websocket',{predicate:ws => ws.url().includes('/api/relay/events')}),
      login(page,baseURL!,'Alex Morgan'),login(phone,baseURL!,'Kevin McCarthy'),
    ])
    await page.goto(baseURL! + 'codename/dashboard.html#relay/with/admin')
    const field = page.locator('.relay-composer textarea')
    await field.fill(marker)
    await page.locator('.relay-composer input[type=file]').setInputFiles({
      name:'dispatch.csv',mimeType:'text/csv',buffer:Buffer.from(marker),
    })
    await Promise.all([
      ws.waitForEvent('framereceived',{predicate:f=>String(f.payload).includes(marker)}),
      page.getByRole('button',{name:'Send message'}).click(),
    ])
    await expect(sender.locator('.unread-total')).toHaveText('[1]')
    await sender.tap()
    const received = phone.locator('.thread-entry').filter({hasText:marker})
    await expect(received.locator('p')).toHaveText(marker)
    await expect(received.getByRole('button',{name:'Download dispatch.csv'})).toBeVisible()
    await received.locator('p').tap()
    await received.locator('.reaction-trigger').tap()
    await phone.locator('.emoji-grid button').first().tap()
    await phone.keyboard.press('Escape')
    const sent = page.locator('.thread-entry').filter({hasText:marker})
    await expect(sent.locator('.reaction-chip')).toHaveCount(1)
    await sent.locator('.reaction-chip').click()
    await expect(received.locator('.reaction-chip')).toContainText('2')
    await phone.locator('.relay-composer textarea').fill('Received')
    await phone.getByRole('button',{name:'Send reply'}).tap()
    await expect(sent.locator('.reply-count')).toHaveText('1 reply')
    await sent.locator('.reply-summary').click()
    for (const client of [page,phone]) {
      const replies = client.locator('.inline-replies')
      await expect(replies.locator('p')).toHaveText(['Received'])
      await expect(replies.getByRole('button',{name:'Reply',exact:true})).toHaveCount(0)
    }
    // No previous attachments exist. Receipts and reactions must not refetch this file.
    expect(fileReads).toHaveLength(1)
    await phone.goto(baseURL!)
    await phone.getByRole('button',{name:'Kevin McCarthy'}).click()
    await expect(sender).toBeVisible()
    await expect(sender.locator('.unread-total')).toHaveCount(0)
    await sender.tap()
    await expect(phone.locator('.thread-entry p').filter({hasText:marker})).toHaveCount(1)
    const root = await sent.getAttribute('data-message-id')
    const receiver = phone.locator('[data-message-id="' + root + '"]')
    await expect(receiver.getByRole('button',{name:'Message actions'})).toHaveCount(0)
    await sent.hover()
    await sent.getByRole('button',{name:'Message actions'}).click()
    await page.getByRole('menuitem',{name:'Edit message'}).click()
    await page.getByRole('textbox',{name:'Message text'}).fill(marker + ' revised')
    await page.getByRole('button',{name:'Save changes'}).click()
    await expect(receiver.locator('p')).toContainText(marker + ' revised')
    await sent.hover()
    await sent.getByRole('button',{name:'Message actions'}).click()
    await page.getByRole('menuitem',{name:'Delete message'}).click()
    await page.getByRole('dialog').getByRole('button',{name:'Delete message'}).click()
    await expect(receiver.locator('p')).toHaveText('Message deleted')
    await expect(receiver.locator('.draft-file, .reaction-trigger')).toHaveCount(0)
    await expect(receiver.locator('.reaction-chip')).toHaveText(/2$/)
    await expect(receiver.locator('.reaction-chip')).toHaveAttribute('aria-disabled','true')
    await expect(receiver.locator('.reply-count')).toHaveText('1 reply')
    expect(fileReads[0]).toContain(root)
    expect((await phone.request.get(fileReads[0])).status()).toBe(404)
    // Both sessions reload from the server. Each browser should reopen its
    // own expanded thread without caching the deleted message or its file.
    await Promise.all([page.reload(),phone.reload()])
    for (const p of [page,phone]) {
      const retained = p.locator('[data-message-id="' + root + '"]')
      await expect(retained.locator('p')).toHaveText('Message deleted')
      await expect(retained.locator('.reaction-chip')).toHaveText(/2$/)
      await expect(retained.locator('.reaction-trigger')).toHaveCount(0)
      await expect(retained.locator('.reply-summary')).toHaveAttribute('aria-expanded','true')
      await expect(p.locator('.inline-replies p')).toHaveText(['Received'])
      expect(await p.evaluate(()=>JSON.stringify(localStorage))).not.toContain(marker)
    }
  } finally { await phone.close() }
})

test('losing the write confirmation retries the same send and keeps it private on account switch', async ({page,baseURL}) => {
  await login(page,baseURL!,'Kyle McCarthy')
  await page.goto(baseURL! + 'codename/dashboard.html#relay/with/ops')
  const ids:string[] = []
  const marker = 'Confirm ' + randomUUID()
  await page.route('**/api/relay/commands?**', async route => {
    const command = route.request().postDataJSON()
    if (command.message !== marker) return route.continue()
    ids.push(command.id)
    if (ids.length === 1) {
      // Commit on the actual server, but lose the first HTTP response.
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      await response.dispose()
      return route.abort('failed')
    }
    return route.continue()
  })
  const field = page.locator('.relay-composer textarea')
  await field.fill(marker)
  await page.reload()
  await expect(field).toHaveValue(marker)
  await field.press('Enter')
  await expect(field).toHaveValue('')
  expect(ids).toHaveLength(2)
  expect(ids[0]).toBe(ids[1])
  const saved = page.getByText(marker,{exact:true})
  await expect(saved).toHaveCount(1)
  await page.reload()
  await expect(saved).toHaveCount(1)
  await expect(field).toHaveValue('')
  // Switching the client-side demo ID never changes the verified server identity.
  await page.evaluate(() => sessionStorage.setItem('forgeworks.session.user.v1','ops'))
  const [denied] = await Promise.all([page.waitForResponse('**/api/relay/session?**'),page.reload()])
  expect(denied.status()).toBe(401)
  await expect(page.getByText('Sign in to the matching workspace account to open Relay.')).toBeVisible()
  await expect(saved).toHaveCount(0)
})

test('a missing server session blocks history and rejects a send without committing it', async ({page,context,baseURL}) => {
  const chat = 'codename/dashboard.html#relay/with/admin'
  const restricted = page.getByText('Sign in to the matching workspace account to open Relay.')
  const [anonymous] = await Promise.all([page.waitForResponse('**/api/relay/session?**'),page.goto(chat)])
  expect(anonymous.status()).toBe(401)
  await expect(restricted).toBeVisible()
  await expect(page.getByRole('log')).toHaveCount(0)

  await login(page,baseURL!,'Alex Morgan')
  await page.goto(chat)
  const input = page.getByRole('textbox',{name:'Message Kevin McCarthy'})
  const history = page.getByRole('log')
  await input.fill('Before session loss')
  await input.press('Enter')
  await expect(history).toContainText('Before session loss')

  // Leave the socket and demo profile intact, but remove the real HTTP session.
  await context.clearCookies()
  await input.fill('Denied send')
  const [denied] = await Promise.all([page.waitForResponse('**/api/relay/commands?**'),input.press('Enter')])
  expect(denied.status()).toBe(401)
  await expect(restricted).toBeVisible()
  await expect(history).toHaveCount(0)
  await expect(input).toHaveCount(0)

  // A fresh login must replay only the durable, authorized message.
  await login(page,baseURL!,'Alex Morgan')
  await page.goto(chat)
  await expect(history).toContainText('Before session loss')
  await expect(history).not.toContainText('Denied send')
})

test('connected shortcuts follow the verified member across platforms', async ({page,browser,baseURL}) => {
  const other = await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
  const key = '/api/relay/bindings?workspaceId=local&userId=admin'
  const open = async (p: Page, platform: string) => {
    await p.addInitScript(value => Object.defineProperty(navigator,'platform',{value}),platform)
    await login(p,baseURL!,'Kevin McCarthy')
  }
  try {
    await open(page,'MacIntel')
    const before = await (await page.request.get(key)).json()
    expect(before.overrides.notifications).toBeUndefined()
    await openSettings(page)
    const dialog = page.getByRole('dialog',{name:'Settings'})
    await dialog.getByRole('button',{name:'Key bindings'}).click()
    const toggle = dialog.getByRole('button',{name:/^Toggle notifications,/})
    const saved = () => page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/api/relay/bindings?'))
    const first = saved()
    await toggle.click()
    await page.keyboard.press('Meta+k')
    expect((await first).status()).toBe(204)
    await expect(toggle).toHaveText('⌘ K')
    expect(await (await page.request.get(key)).json()).toEqual({
      revision:before.revision+1,overrides:{notifications:'Mod+K',modes:{}},
    })
    expect(await page.evaluate(() => localStorage.getItem('codename.bindings.v1.admin'))).toBeNull()
    await open(other,'Win32')
    await expect(other.locator('.bell-button')).toHaveAttribute('aria-keyshortcuts','Control+K')
    await other.keyboard.press('Control+k')
    await expect(other).toHaveURL(/#inbox$/)
    await page.bringToFront()
    const cleared = saved()
    await dialog.getByRole('button',{name:'Clear shortcut for Toggle notifications'}).click()
    expect((await cleared).status()).toBe(204)
    expect(await (await page.request.get(key)).json()).toEqual({
      revision:before.revision+2,overrides:{modes:{}},
    })
    await other.reload()
    await expect(other.locator('.bell-button')).toBeVisible()
    await expect(other.locator('.bell-button')).not.toHaveAttribute('aria-keyshortcuts')
    expect((await page.request.get(key.replace('admin','ops'))).status()).toBe(401)
  } finally { await other.close() }
})

test('separate groups share only their own history and freeze it at each departure', async ({browser,page,baseURL}) => {
  const phone = await browser.newPage({viewport:{width:360,height:740},hasTouch:true,colorScheme:'dark'})
  const marker = 'Packing slip ' + randomUUID()
  const label = 'Dispatch ' + randomUUID()
  const seed = createSeed()
  seed.users.push({...seed.users[0],id:'jordan',name:'Jordan Lee'})
  seed.grants.jordan = []
  for (const tab of [page,phone]) await tab.addInitScript(state => {
    const key = 'forgeworks.procurement.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(state))
  },seed)
  // Exercise both delivery orders against the real handler. Delay the group
  // creation event until the acknowledgement has opened the new route.
  let hold = false
  const waiting:Array<() => void> = []
  await page.routeWebSocket('**/api/relay/events?*', socket => {
    socket.connectToServer().onMessage(data => {
      if (hold) waiting.push(() => socket.send(data))
      else socket.send(data)
    })
  })
  const button = (tab:Page,name:string) => tab.getByRole('button',{name,exact:true})
  async function send(tab:Page,text:string) {
    await tab.locator('.relay-composer textarea').fill(text)
    await button(tab,'Send message').click()
    await expect(tab.getByRole('log')).toContainText(text)
  }
  async function add(tab:Page,name:string) {
    await button(tab,'Conversation members').click()
    await button(tab,'Add user').click()
    await tab.getByRole('menuitem',{name}).click()
    await expect(tab.locator('.thread-title small')).toHaveText('4 members')
  }
  try {
    await Promise.all([login(page,baseURL!,'Alex Morgan'),login(phone,baseURL!,'Kevin McCarthy')])
    await page.goto(baseURL! + 'codename/dashboard.html#relay/with/finance')
    await send(page,'Private ' + marker)
    await expect(page.locator('.thread-tools button')).toHaveAccessibleName('Search thread')
    await button(page,'New').click()
    const to = page.getByRole('combobox',{name:'To',exact:true})
    for (const name of ['Kyle McCarthy','Jordan Lee']) {
      await to.fill(name)
      await page.getByRole('option',{name}).click()
    }
    hold = true
    await button(page,'Create group').click()
    await expect(page).toHaveURL(/relay\/with\/group%3A/i)
    const group = decodeURIComponent(new URL(page.url()).hash.split('/').at(-1)!)
    await expect(page.getByText('Opening conversation…')).toBeVisible()
    hold = false
    for (const release of waiting) release()
    await expect(page.locator('.thread-notice')).toHaveText('You created the group')
    await expect(page.getByRole('log')).not.toContainText(marker)
    await page.locator('.relay-composer input[type=file]').setInputFiles({
      name:'packing.csv',mimeType:'text/csv',buffer:Buffer.from(marker),
    })
    await send(page,marker)
    await add(page,'Kevin McCarthy')
    await expect(page.locator('.thread-notice').last()).toHaveText('You added Kevin McCarthy to the chat')
    const chat = phone.locator('.message-contact').filter({hasText:'Alex Morgan added you to the chat'}).first()
    await expect(chat).toBeVisible()
    await expect(chat.locator('.unread-total')).toHaveCount(0)
    await expect(phone.locator('.notification-card').filter({hasText:/Member added|added you/})).toHaveCount(0)
    await chat.tap()
    await expect(phone.locator('.thread-notice')).toHaveText(['Alex Morgan created the group','Alex Morgan added you to the chat'])
    await expect(phone.getByRole('log')).not.toContainText('Private ' + marker)
    await expect(button(phone,'Download packing.csv')).toBeVisible()
    const options = button(phone,'Conversation options')
    await options.tap()
    await phone.getByRole('menuitem',{name:'Edit name'}).tap()
    await phone.getByRole('textbox',{name:'Conversation name'}).fill(label)
    await button(phone,'Save').tap()
    await expect(phone.locator('dialog[open]')).toHaveCount(0)
    await expect(page.locator('.thread-title h2')).toHaveText(label)
    await button(phone,'Conversation members').tap()
    await button(phone,'Remove Alex Morgan').tap()
    await button(phone,'Remove').tap()
    await expect(phone.locator('dialog[open]')).toHaveCount(0)
    await expect(phone.locator('.thread-title small')).toHaveText('3 members')
    await expect(page.locator('.thread-title small')).toHaveText('No longer a member')
    // A removed member's valid cookie cannot authorize a stale group write.
    const denied = await page.request.post('/api/relay/commands?workspaceId=local&userId=ops',{
      headers:{Origin:new URL(baseURL!).origin},
      data:{id:randomUUID(),action:'send',peer:group,message:'Sent while removed'},
    })
    expect(denied.status()).toBe(403)
    await send(phone,'Verified ' + marker)
    await page.reload()
    await expect(page.locator('.thread-title h2')).toHaveText(label)
    await expect(page.locator('.relay-composer')).toHaveCount(0)
    await expect(page.locator('.thread-tools button')).toHaveAccessibleName('Search thread')
    await expect(page.getByRole('log')).not.toContainText('Verified ' + marker)
    await expect(button(page,'Download packing.csv')).toBeVisible()
    await add(phone,'Alex Morgan')
    await expect(page.getByRole('log')).toContainText('Verified ' + marker)
    await expect(page.getByRole('log')).not.toContainText('Sent while removed')
    // Both members can ask to leave at four. The first confirmed departure
    // must dismiss the other user's now-invalid sidebar confirmation.
    await button(page,'Conversation actions for ' + label).press('ArrowDown')
    await page.getByRole('menuitem',{name:'Leave group'}).click()
    await expect(page.getByRole('dialog',{name:'Leave conversation?'})).toBeVisible()
    await options.tap()
    await phone.getByRole('menuitem',{name:'Leave conversation'}).tap()
    await button(phone,'Leave conversation').tap()
    await expect(phone.locator('.thread-title small')).toHaveText('No longer a member')
    await expect(page.locator('.thread-title small')).toHaveText('3 members')
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await send(page,'After departure ' + marker)
    await phone.reload()
    await expect(button(phone,'Download packing.csv')).toBeVisible()
    await expect(phone.getByRole('log')).not.toContainText('After departure ' + marker)
    await expect(phone.locator('.notification-card')).toHaveCount(0)
    await page.goto(baseURL! + 'codename/dashboard.html#relay/with/finance')
    await expect(page.getByRole('log')).toContainText('Private ' + marker)
    await expect(page.getByRole('log')).not.toContainText('Verified ' + marker)
  } finally { await phone.close() }
})

test('conversation preferences follow the verified member across sessions without changing the peer', async ({browser,page,baseURL}) => {
  const second = await browser.newPage({viewport:{width:390,height:760},hasTouch:true})
  const peer = await browser.newPage()
  const marker = 'Shipment ' + randomUUID()
  try {
    await Promise.all([login(page,baseURL!,'Kevin McCarthy'), login(second,baseURL!,'Kevin McCarthy'),login(peer,baseURL!,'Kyle McCarthy')])
    await page.goto(baseURL!+'codename/dashboard.html#relay/with/finance')
    await page.locator('.relay-composer textarea').fill(marker)
    await page.getByRole('button',{name:'Send message'}).click()
    const direct = (tab:Page,name:string) => tab.locator('.conversation-row').filter({has:tab.getByText(name,{exact:true})})
    const row = direct(page,'Kyle McCarthy')
    const mirror = direct(second,'Kyle McCarthy')
    const recipient = direct(peer,'Kevin McCarthy')
    await expect(mirror).toContainText(marker)
    await expect(recipient).toContainText(marker)
    const choose = async (name:string) => {
      await row.hover()
      await row.locator('.conversation-caret').click()
      await page.getByRole('menuitem',{name,exact:true}).click()
    }
    await choose('Pin')
    await expect(mirror.locator('[aria-label=Pinned]')).toBeVisible()
    await choose('Mute')
    await expect(mirror.locator('[aria-label=Muted]')).toBeVisible()
    await choose('Mark as unread')
    await expect(mirror.locator('.unread-total')).toHaveText('[1]')
    await second.reload()
    await expect(mirror.locator('.unread-total')).toHaveText('[1]')
    await expect(recipient.locator('[aria-label=Pinned],[aria-label=Muted]')).toHaveCount(0)
    await second.getByRole('button',{name:'Mark all as read'}).tap()
    await expect(row.locator('.unread-total')).toHaveCount(0)
    await page.getByRole('button',{name:'Back to Relay'}).click()
    await peer.goto(baseURL!+'codename/dashboard.html#relay/with/admin')
    await peer.locator('.relay-composer textarea').fill('Muted ' + marker)
    await peer.getByRole('button',{name:'Send message'}).click()
    for (const tab of [page,second]) {
      const chat = direct(tab,'Kyle McCarthy')
      await expect(chat).toContainText('Muted ' + marker)
      await expect(chat.locator('.unread-total')).toHaveText('[1]')
      await expect(tab.locator('.notification-card').filter({hasText:marker})).toHaveCount(0)
    }
    await choose('Delete')
    await page.getByRole('dialog').getByRole('button',{name:'Delete',exact:true}).click()
    await expect(mirror).toHaveCount(0)
    await expect(row).toHaveCount(0)
    await peer.goto(baseURL!+'codename/dashboard.html#relay/with/admin')
    await expect(peer.getByRole('log')).toContainText(marker)
    await peer.locator('.relay-composer textarea').fill('Arrived')
    await peer.getByRole('button',{name:'Send message'}).click()
    await expect(mirror).toContainText('Arrived')
    await mirror.tap()
    await expect(second.getByRole('log')).not.toContainText(marker)
    await expect(second.getByRole('log')).toContainText('Arrived')
  } finally { await second.close(); await peer.close() }
})
