import { agentSeed, useAgent } from './agentSeed'
import { openSettings } from './settings'
import { seedPromotedSkill } from './skills'
import { characterPositions, searchHits } from './searchHighlights'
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

    test('Relay alerts rise only on the first desktop arrival and stack behind the newest card', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed)),agentSeed())
      await page.goto('./dashboard.html#catalog')
      await page.locator('.bell-button').waitFor()
      // Stretch only card arrivals so the test can scrub the real animation in every engine.
      await page.addStyleTag({content:'.notification-card { --nav-duration-ms:30000 }'})
      const cards = page.locator('.notification-card')
      const front = page.locator('.notification-card[data-position=front]')
      const send = async (message:string) => {
        await page.evaluate(message => {
          const key = 'forgeworks.procurement.v1'
          const oldValue = localStorage.getItem(key)!
          const state = JSON.parse(oldValue)
          state.notifications.unshift({id:message,kind:'chat',senderId:'admin',userId:'ops',message,
            read:false,createdAt:new Date().toISOString()})
          const newValue = JSON.stringify(state)
          localStorage.setItem(key,newValue)
          window.dispatchEvent(new StorageEvent('storage',{key,oldValue,newValue,storageArea:localStorage}))
        },message)
        await expect(front).toContainText(message)
      }
      const frame = (progress:number) => cards.evaluateAll((nodes,progress) => {
        for (const node of nodes) {
          const animation = node.getAnimations()[0]
          animation.pause()
          animation.currentTime = Number(animation.effect!.getTiming().duration) * progress
        }
        return nodes.map(node => {
          const box = node.getBoundingClientRect()
          return {top:box.top,gap:innerHeight-box.bottom,opacity:Number(getComputedStyle(node).opacity)}
        })
      },progress)
      await send('First arrival')
      const [start] = await frame(0)
      const [middle] = await frame(.5)
      expect(start.opacity).toBe(0)
      expect(middle.opacity).toBeGreaterThan(0)
      expect(middle.opacity).toBeLessThan(1)
      await front.evaluate(node => node.getAnimations()[0].finish())
      await expect(front).toHaveCSS('opacity','1')
      if (mobile) {
        expect([start.top,middle.top,(await front.boundingBox())!.y]).toEqual([16,16,16])
        return
      }
      expect(start.gap).toBeCloseTo(0)
      expect(middle.gap).toBeGreaterThan(0)
      expect(middle.gap).toBeLessThan(16)
      await send('Second arrival')
      const [older,newer] = await frame(0)
      expect([older.gap,newer.gap,older.opacity,newer.opacity]).toEqual([16,16,1,0])
      const [moving,arriving] = await frame(.5)
      expect(arriving.gap).toBeCloseTo(16)
      expect(arriving.opacity).toBeGreaterThan(0)
      expect(arriving.opacity).toBeLessThan(1)
      expect(moving.gap).toBeCloseTo(16 - 8 * arriving.opacity,1)
      await page.emulateMedia({reducedMotion:'reduce'})
      await expect(front).toHaveCSS('opacity','1')
      await expect(cards.first()).toHaveJSProperty('inert',true)
      await expect(cards.first()).toHaveCSS('opacity','0.75')
      expect(await cards.first().evaluate(node => innerHeight - node.getBoundingClientRect().bottom)).toBeCloseTo(8)
    })

    if (mobile) test('navigation covers Relay conversation and reply headers', async ({page}) => {
      const state = agentSeed()
      const chat = {kind:'chat' as const, userId:'ops', senderId:'admin', read:true}
      state.notifications = [
        {...chat,id:'child',replyTo:'parent',message:'Confirmed',createdAt:new Date().toISOString()},
        {...chat,id:'parent',message:'Ready?',createdAt:new Date(Date.now()-60000).toISOString()},
      ]
      await page.addInitScript(data => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data)),state)
      await page.goto('./dashboard.html#relay/with/admin')
      const toggle = page.getByRole('button',{name:'Open navigation'})
      const agent = page.getByRole('link',{name:'Agent',exact:true})
      const openDrawer = async () => {
        await toggle.tap()
        await expect(page.getByRole('button',{name:'Close navigation'})).toBeFocused()
        // Inert content can still paint over a link even when the tap succeeds.
        const visible = await agent.screenshot()
        const withoutHeader = await agent.screenshot({style:'.thread-header { visibility:hidden; }'})
        expect(visible.equals(withoutHeader)).toBe(true)
      }
      const replies = page.getByRole('button',{name:'1 reply'})
      await expect(replies).toBeVisible()
      await openDrawer()
      const header = (await page.locator('.thread-header').boundingBox())!
      await page.touchscreen.tap(width - 16,header.y + header.height / 2)
      await expect(toggle).toBeFocused()
      await replies.tap()
      await expect(page.getByRole('heading',{name:'Thread',exact:true})).toBeVisible()
      await openDrawer()
      await agent.tap()
      await expect(page.getByLabel('Message Agent')).toBeVisible()
      await expect(toggle).toHaveAttribute('aria-expanded','false')
    })

    test('Relay reaction names align with the chip below and flip above near the safe edge', async ({page}) => {
      const state = agentSeed()
      const reactions = Object.fromEntries(['👍','🙌','🎉','🙂','🚀'].map(glyph => [glyph,['ops','admin','finance']]))
      state.notifications = [{id:'delivery',kind:'chat',userId:'ops',senderId:'admin',read:true,
        createdAt:new Date().toISOString(),message:'Confirmed',reactions}]
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed)),state)
      await page.goto('./dashboard.html#relay/with/admin')
      await page.addStyleTag({content:'html { font-size:125% !important }'})
      const chips = page.locator('.reaction-chip')
      const tip = page.getByRole('tooltip')
      await chips.last().waitFor()
      await page.evaluate(() => document.fonts.ready)
      const pointer = {pointerType:'touch',pointerId:1,isPrimary:true}
      for (const above of [false,true]) {
        const chip = above ? chips.last() : chips.first()
        await chip.scrollIntoViewIfNeeded()
        if (above) {
          // Leave the trigger visible, but less than one tooltip row below it.
          const inset = await chip.evaluate(node => innerHeight - node.getBoundingClientRect().bottom - 12)
          await page.addStyleTag({content:'.workspace-tooltip { --safe-bottom:' + inset + 'px }'})
        }
        if (mobile) await chip.dispatchEvent('pointerdown',pointer)
        else if (above) await chip.focus()
        else await chip.hover()
        await expect(tip).toContainText('You')
        await expect(tip).toContainText('Kyle McCarthy')
        await expect(tip).toBeInViewport({ratio:1})
        const box = (await chip.boundingBox())!
        const label = (await tip.boundingBox())!
        expect(label.x).toBeCloseTo(box.x,0)
        const gap = above ? box.y - label.y - label.height : label.y - box.y - box.height
        expect(gap).toBeCloseTo(8,0)
        if (mobile) await chip.dispatchEvent('pointerup',pointer)
        await page.keyboard.press('Escape')
        await expect(tip).toHaveCount(0)
      }
    })

    test('Relay recipient highlights stay inline for long names and addresses', async ({page}) => {
      const seed = agentSeed()
      const name = 'Camille Avery Toff ' + 'Montgomery'.repeat(6)
      const email = 'camille.montgomery@example.com'
      Object.assign(seed.users[1],{name,email})
      await page.addInitScript(state => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(state)),seed)
      await page.goto('./dashboard.html#relay/compose')
      await page.addStyleTag({content:'html { font-size:125% !important }'})
      const input = page.getByRole('combobox',{name:'To'})
      await input.focus()
      const option = page.getByRole('option').filter({hasText:name})
      await expect(option).toHaveAccessibleName(name + ' ' + email)
      await page.evaluate(() => document.fonts.ready)
      const details = option.locator('.recipient-details')
      const before = await characterPositions(details)
      for (const term of ['f','Av','m','mi','mill']) {
        await input.fill(term)
        expect(await characterPositions(details)).toEqual(before)
      }
      expect((await searchHits(option)).map(hit => hit.text)).toEqual(['mill','mill'])
      await expect(option).toBeInViewport({ratio:1})
      const lines = option.locator('.recipient-details > *')
      await expect(lines).toHaveText([name,email])
      for (const line of await lines.all()) {
        await expect(line).toHaveCSS('text-overflow','ellipsis')
        await expect(line).toHaveCSS('white-space','nowrap')
        expect(await line.evaluate(node => Math.abs(node.getBoundingClientRect().height - parseFloat(getComputedStyle(node).lineHeight)))).toBeLessThan(1)
      }
      await input.press('ArrowDown')
      await input.press('Enter')
      await expect(page.getByRole('button',{name:'Remove ' + name})).toBeInViewport({ratio:1})
      expect(await page.evaluate(() => CSS.highlights.has('relay-match'))).toBe(false)
    })

    test('Relay member list fits the header, preserves hover focus and supports keyboard dismissal', async ({page,browserName}) => {
      const seed = agentSeed()
      const groupId = 'group:12345678-1234-1234-1234-123456789012'
      const longName = 'Jordan ' + 'Montgomery'.repeat(6)
      seed.users.push({...seed.users[0],id:'jordan',name:longName})
      seed.users.push({...seed.users[1],id:'pat',name:'Pat Rivera'})
      seed.grants.jordan = []
      seed.grants.pat = []
      seed.users[1].photo = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 80
        canvas.height = 48
        return canvas.toDataURL('image/jpeg')
      })
      seed.accent = mobile ? '#1552bc' : 'Indigo'
      seed.notifications = [{id:'dispatch',kind:'chat',groupId,groupName:'Dispatch team',userId:groupId,
        participants:seed.users.map(user => user.id),readBy:['ops'],read:true,senderId:'finance',
        createdAt:new Date().toISOString(),message:'Check the dispatch file'}]
      await page.addInitScript(state => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(state)),seed)
      await page.emulateMedia({colorScheme:mobile ? 'dark' : 'light'})
      await page.goto('./dashboard.html#relay/with/' + encodeURIComponent(groupId))
      const tools = page.getByRole('group',{name:'Conversation tools'})
      const faces = tools.getByRole('button',{name:'Conversation members'})
      const list = page.getByRole('dialog',{name:'Conversation members'})
      const search = tools.getByRole('button',{name:'Search thread'})
      const options = tools.getByRole('button',{name:'Conversation options'})
      await expect(tools).toBeInViewport({ratio:1})
      await expect(page.locator('.thread-header > .avatar svg')).toBeVisible()
      expect(await tools.getByRole('button').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))))
        .toEqual(['Conversation members','Search thread','Conversation options'])
      const stack = await faces.locator('.avatar:visible').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()))
      expect(stack).toHaveLength(4)
      await expect(faces).toHaveAccessibleDescription('5 members')
      const overflow = faces.locator('.avatar').last().locator('.lucide-plus')
      await expect(overflow).toBeVisible()
      const messageAvatar = (await page.locator('.entry-face .avatar').boundingBox())!
      for (const [index,face] of stack.entries()) {
        expect(face.width).toBe(messageAvatar.width)
        expect(face.height).toBe(face.width)
        if (index) expect(stack[index-1].right - face.left).toBeCloseTo(10,0)
      }
      // The uncovered initials and the image behind each seam must stay
      // inside their own layer, even on top of the final plus circle.
      const seams = await faces.locator('.avatar').evaluateAll(nodes => nodes.slice(1).map((node,i) => {
        const box = node.getBoundingClientRect()
        const edge = nodes[i].getBoundingClientRect().right
        const top = document.elementFromPoint((box.left + edge) / 2,box.top + box.height / 2)
        return top?.closest('.avatar') === node
      }))
      expect(seams).toEqual([true,true,true])
      const photo = faces.locator('img')
      await expect(photo).toHaveJSProperty('naturalWidth',80)
      await expect(photo).toHaveCSS('object-fit','cover')
      await expect(photo).toHaveCSS('object-position','50% 50%')
      expect((await photo.boundingBox())!.width).toBe(messageAvatar.width)
      expect((await photo.boundingBox())!.height).toBe(messageAvatar.height)
      for (const offset of await faces.locator('.avatar').evaluateAll(nodes => nodes.flatMap(node => {
        const frame = node.getBoundingClientRect()
        const content = node.firstElementChild!.getBoundingClientRect()
        return [(content.left+content.right-frame.left-frame.right)/2,(content.top+content.bottom-frame.top-frame.bottom)/2]
      }))) expect(Math.abs(offset)).toBeLessThan(1)
      if (!mobile) {
        await search.focus()
        await faces.hover()
        await expect(list).toBeVisible()
        await expect(search).toBeFocused()
        await list.hover()
        await page.mouse.move(0,0)
        await expect(list).toHaveCount(0)
      }
      await page.addStyleTag({content:'html { font-size:125% !important }'})
      if (mobile) await overflow.tap()
      else await faces.press('ArrowDown')
      await expect(list).toBeFocused()
      await expect(list).toBeInViewport({ratio:1})
      await expect(list.getByRole('listitem')).toHaveCount(5)
      await expect(list.getByRole('button',{name:'Add user'})).toBeDisabled()
      await expect(faces).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
      await expect(faces).toHaveCSS('border-radius','0px')
      await expect(list).toContainText(longName)
      expect(await list.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
      await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
      await expect(list.getByRole('button',{name:/^Remove /}).first()).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(faces).toBeFocused()
      await options.press('ArrowDown')
      await expect(page.getByRole('menuitem',{name:'Edit name'})).toBeFocused()
      await page.keyboard.press('Enter')
      const input = page.getByRole('textbox',{name:'Conversation name'})
      await expect(input).toBeFocused()
      await expect(input).toHaveValue('Dispatch team')
      await input.fill('x'.repeat(81))
      await expect(page.getByRole('alert')).toHaveText('Use up to 80 characters.')
      await expect(page.getByRole('button',{name:'Save',exact:true})).toBeDisabled()
      await page.keyboard.press('Escape')
      await expect(options).toBeFocused()
      await search.press('Enter')
      await expect(page.getByRole('searchbox',{name:'Search thread'})).toBeFocused()
      await expect(faces).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(search).toBeFocused()
    })

    test('Leave group in the Relay sidebar requires four members and keeps the conversation readable', async ({page}) => {
      const state = agentSeed()
      state.users.push({...state.users[0],id:'jordan',name:'Jordan Lee'})
      state.grants.jordan = []
      state.notifications = ['Dispatch','Design'].map((groupName,i) => {
        const groupId = 'group:12345678-1234-1234-1234-12345678901' + i
        return {id:'group'+i,kind:'chat',groupId,groupName,userId:groupId,senderId:'finance',
          participants:state.users.slice(0,4-i).map(user => user.id),readBy:['ops'],read:true,
          createdAt:new Date().toISOString(),message:'Notes for ' + groupName}
      })
      await page.addInitScript(seed => localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(seed)),state)
      await page.goto('./dashboard.html#relay')
      const contact = (name:string) => page.locator('.message-contact').filter({hasText:name})
      const leave = page.getByRole('menuitem',{name:'Leave group',exact:true})
      const press = (item:Locator) => mobile ? item.tap() : item.click()
      const menu = page.getByRole('menu',{name:/Conversation actions/})
      const dispatch = contact('Dispatch')
      const trigger = mobile ? dispatch : page.getByRole('button',{name:'Conversation actions for Dispatch'})
      await contact('Design').press('Shift+F10')
      await expect(menu).toBeVisible()
      await expect(leave).toHaveCount(0)
      await page.keyboard.press('Escape')
      if (mobile) {
        const pointer = {pointerType:'touch',isPrimary:true,pointerId:2}
        await dispatch.dispatchEvent('pointerdown',pointer)
        await expect(leave).toBeVisible()
        await dispatch.dispatchEvent('pointerup',pointer)
      } else {
        await dispatch.hover()
        await trigger.click()
      }
      await expect(leave).toBeInViewport({ratio:1})
      await press(leave)
      const dialog = page.getByRole('dialog',{name:'Leave conversation?'})
      await expect(dialog).toContainText('Dispatch')
      await press(dialog.getByRole('button',{name:'Cancel'}))
      await expect(trigger).toBeFocused()
      await trigger.press('ArrowDown')
      await page.keyboard.press('End')
      await expect(leave).toBeFocused()
      await page.keyboard.press('Enter')
      await press(dialog.getByRole('button',{name:'Leave conversation',exact:true}))
      await expect(dialog).toHaveCount(0)
      await dispatch.press('Shift+F10')
      await expect(menu.getByRole('menuitem')).toHaveText(['Delete','Pin'])
      await page.keyboard.press('Escape')
      await press(dispatch)
      await expect(page.locator('.thread-title small')).toHaveText('No longer a member')
      await expect(page.getByRole('log')).toContainText('Notes for Dispatch')
      await expect(page.locator('.relay-composer')).toHaveCount(0)
    })

    test('a same-name promotion previews and opens only the published copy', async ({page}) => {
      const state = agentSeed()
      const name = 'Warehouse count'
      const createdAt = new Date().toISOString()
      const description = 'Use the workspace stock report. '.repeat(20).trim()
      state.skills = [{id:'source',userId:'finance',name,instructions:'Private notes',createdAt}]
      state.workspaceSkills = [{id:'review',name,submittedName:name,sourceId:'source',submittedBy:'finance',description,createdAt}]
      state.notifications = [{id:'notice-1',kind:'skills',userId:'finance',senderId:'admin',read:true,createdAt,
        message:name + ' was promoted to the workspace.',
        skill:{action:'promote',sourceId:'source',workspaceId:'review',name,workspaceName:name}}]
      await page.addInitScript(data => {
        sessionStorage.setItem('forgeworks.session.user.v1','finance')
        localStorage.setItem('forgeworks.procurement.v1',JSON.stringify(data))
      },{...state,version:4})
      await page.emulateMedia({colorScheme:mobile ? 'dark' : 'light'})
      await page.goto('./dashboard.html#relay/with/admin')
      await page.addStyleTag({content:'html { font-size:125% !important }'})
      const pill = page.getByRole('log').getByRole('button',{name})
      await expect(pill).toHaveAccessibleDescription('View workspace skill')
      const tip = page.locator('.skill-tooltip')
      if (mobile) {
        // Hybrid devices can deliver mouse events before :hover starts matching.
        await pill.dispatchEvent('pointerover',{pointerType:'mouse',buttons:0})
        await expect(tip).toBeVisible()
        await pill.dispatchEvent('pointerout',{pointerType:'mouse'})
        await expect(tip).toHaveCount(0)
      }
      await page.keyboard.press('Tab')
      await pill.focus()
      await expect(tip).toBeInViewport({ratio:.99})
      await expect(tip.locator('strong')).toHaveText(name)
      await expect(tip.locator('p')).toHaveText(description)
      await expect(tip).toContainText('Workspace')
      await page.keyboard.press('Escape')
      await expect(tip).toHaveCount(0)
      await expect(pill).toBeFocused()
      if (mobile) await pill.tap()
      else await pill.press('Enter')
      const dialog = page.getByRole('dialog',{name:'Settings'})
      await expect(dialog.getByText(description)).toBeVisible()
      await expect(dialog.locator('textarea')).toHaveCount(0)
      await dialog.getByRole('button',{name:'Back to Skills'}).click()
      await expect(dialog.getByRole('region',{name:'Workspace'}).getByRole('button',{name})).toBeFocused()
      const submission = dialog.getByRole('region',{name:'History'}).getByRole('button',{name})
      await expect(submission).toHaveAccessibleDescription(/Promoted .*Active/)
      await submission.press('Enter')
      await expect(dialog.getByText('History · Promoted')).toBeVisible()
      await expect(dialog.getByText(description)).toBeVisible()
      await dialog.getByRole('button',{name:'Back to Skills'}).click()
      await expect(submission).toBeFocused()
    })

    test('Relay keyboard tooltips stay on desktop and dismiss on activation', async ({page}) => {
      await page.goto('./dashboard.html#relay/with/admin')
      const tip = page.getByRole('tooltip')
      const search = page.getByRole('button',{name:'Search thread'})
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
      if (!mobile) test(density + ' org chart search keeps focus when adding and dismissing matches', async ({page, browserName}) => {
        await page.emulateMedia({colorScheme:compact ? 'dark' : 'light'})
        await page.addInitScript(choice => {
          sessionStorage['forgeworks.session.user.v1'] = 'admin'
          localStorage.setItem('codename.density.v1.demo/admin', choice)
        }, density)
        await page.goto('./dashboard.html#org-chart')
        const search = page.getByRole('combobox', {name:'Search workspace users'})
        await search.click()
        const menu = page.getByRole('listbox', {name:'Workspace users'})
        const options = menu.getByRole('option')
        await checkMenu(menu, options.first(), target, inset)
        await expect(options).toHaveCount(3)
        await search.press('ArrowDown')
        await expect(options.nth(1)).toHaveAttribute('aria-selected','true')
        await search.press('Enter')
        await expect(page.locator('.org-pending')).toContainText('Kevin McCarthy')
        await expect(menu).toHaveCount(0)
        await expect(search).toBeFocused()
        await search.fill('Kevin')
        await expect(menu).toHaveText('No matching users.')
        await search.press('Escape')
        await expect(search).toBeFocused()
        await expect(menu).toHaveCount(0)
        await search.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
        await expect(page.locator('.org-pending')).toBeFocused()
        await page.keyboard.press('Enter')
        await expect(page.locator('.org-node')).toBeInViewport({ratio:1})
      })
      test(density + ' promoted skill menu and confirmation fit and restore keyboard focus', async ({page}) => {
        const name = 'Handoff ' + 'A'.repeat(72)
        await seedPromotedSkill(page, name)
        await page.emulateMedia({colorScheme: compact !== mobile ? 'light' : 'dark'})
        await page.addInitScript(choice => localStorage.setItem('codename.density.v1.demo/admin', choice), density)
        await page.goto('./dashboard.html#agent')
        if (mobile) await page.locator('.mobile-toggle').tap()
        await openSettings(page)
        const settings = page.getByRole('dialog', {name:'Settings'})
        await settings.getByRole('button', {name:'Skills', exact:true}).click()
        const shared = settings.getByRole('region', {name:'Workspace', exact:true})
        const trigger = shared.getByRole('button', {name:'Skill actions'})
        await expect(trigger).toHaveAccessibleDescription(name)
        if (mobile) await trigger.tap()
        else await trigger.press('Enter')
        const menu = settings.getByRole('menu', {name:'Skill actions'})
        const items = menu.getByRole('menuitem')
        await expect(items).toHaveText(['Edit','Delete'])
        await checkMenu(menu, items.nth(1), target, inset)
        await expect(items.first()).toBeFocused()
        await page.keyboard.press('ArrowDown')
        await expect(items.nth(1)).toBeFocused()
        await expect(items.nth(1)).toHaveCSS('outline-width','2px')
        await page.keyboard.press('Enter')
        const confirmation = page.getByRole('dialog', {name:'Delete workspace skill?'})
        await expect(confirmation.getByRole('heading')).toBeFocused()
        await expect(confirmation).toHaveAccessibleDescription(/Handoff/)
        await page.addStyleTag({content:'html { font-size:125% !important }'})
        await page.setViewportSize({width, height:380})
        const remove = confirmation.getByRole('button', {name:'Delete workspace skill'})
        await remove.scrollIntoViewIfNeeded()
        await expect(remove).toBeInViewport({ratio:.99})
        expect(await confirmation.locator('.ui-dialog-body').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
        await page.keyboard.press('Escape')
        await expect(trigger).toBeFocused()
        await expect(shared.getByRole('button', {name})).toBeVisible()
      })
      test(density + ' model allowance dialog supports keyboard dismissal and returns focus', async ({page}) => {
        await page.emulateMedia({colorScheme: compact !== mobile ? 'light' : 'dark'})
        await page.addInitScript(choice => {
          sessionStorage['forgeworks.session.user.v1'] = 'admin'
          localStorage.setItem('codename.density.v1.demo/admin',choice)
        },density)
        await page.goto('./dashboard.html#agent')
        if (mobile) await page.locator('.mobile-toggle').tap()
        await openSettings(page)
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
        const toolbar = page.locator('.topbar').getByRole('group',{name:'Relay actions'})
        await expect(toolbar).toBeInViewport({ratio:1})
        await expect(page.locator('.messenger > aside input')).toHaveCount(0)
        const actions = toolbar.getByRole('button')
        await expect(actions).toHaveCount(2)
        await expect(actions.first()).toHaveAccessibleName('Mark all as read')
        await expect(actions.last()).toHaveAccessibleName('New')
        for (const action of await actions.all()) await expect(action).toHaveCSS('height',target + 'px')
      })
      test(density + ' keeps menu, tooltip and confirmation geometry consistent', async ({page,browserName}) => {
        await useAgent(page)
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
        if (mobile) {
          const size = await page.locator('.bell-close').evaluate(icon => getComputedStyle(icon).width)
          for (const glyph of [close.locator('svg'), page.locator('.menu-close svg')]) {
            await expect(glyph).toHaveCSS('width',size)
            await expect(glyph).toHaveCSS('height',size)
          }
        }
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
        if (!mobile) await page.setViewportSize({width,height:660})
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
        // Neither the desktop navigation labels nor the mobile drawer fade
        // may paint over the menu. Exclude the transparent rounded corners.
        const options = menu.getByRole('menuitem')
        await expect(options).toHaveText(['Switch user','Settings','Sign out'])
        await expect(menu.locator('button + hr + button')).toHaveText(['Settings','Sign out'])
        await expect(options.locator('svg[aria-hidden=true]')).toHaveCount(4)
        const signOut = menu.getByRole('menuitem',{name:'Sign out'})
        const direction = await signOut.locator('svg').evaluate(icon => (icon as SVGSVGElement).getScreenCTM()!.a)
        expect(direction).toBeLessThan(0)
        const labels = await options.locator('.icon-label').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().left))
        expect(new Set(labels).size).toBe(1)
        const icons = await options.locator('svg').evaluateAll(nodes => nodes.map(node => {
          const row = node.parentElement!.getBoundingClientRect()
          const icon = node.getBoundingClientRect()
          const offset = Math.abs(icon.top + icon.height / 2 - row.top - row.height / 2)
          return {inset: node.previousElementSibling ? row.right - icon.right : icon.left - row.left, offset}
        }))
        expect(icons.every(icon => icon.offset <= 0.5 && icon.inset === inset)).toBe(true)
        const bounds = (await menu.boundingBox())!
        const radius = await menu.evaluate(node => parseFloat(getComputedStyle(node).borderRadius))
        const clip = {x:bounds.x + radius,y:bounds.y,width:bounds.width - radius * 2,height:bounds.height}
        const rendered = await page.screenshot({clip})
        const withoutPanel = await page.screenshot({clip,style:'.nav-panel { visibility:hidden; }'})
        expect(rendered.equals(withoutPanel)).toBe(true)
        if (mobile) {
          await page.setViewportSize({width:640,height:220})
          const closeDrawer = (await page.locator('.menu-close').boundingBox())!
          expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(closeDrawer.y + closeDrawer.height)
        }
        const trigger = menu.getByRole('menuitem',{name:'Switch user'})
        const people = page.getByRole('menu',{name:'Switch user'})
        await expect(people).toBeHidden()
        await page.keyboard.press('ArrowDown')
        await expect(menu.getByRole('menuitem',{name:'Settings'})).toBeFocused()
        await page.keyboard.press('ArrowUp')
        await expect(trigger).toHaveCSS('outline-width','2px')
        await page.keyboard.press('ArrowRight')
        await expect(people).toBeInViewport({ratio:1})
        await expect(people.getByRole('menuitemradio').first()).toBeFocused()
        await page.keyboard.press('End')
        await expect(people.getByRole('menuitemradio').last()).toBeInViewport({ratio:1})
        await page.keyboard.press('Escape')
        await expect(people).toBeHidden()
        await expect(trigger).toBeFocused()
        await page.keyboard.press('End')
        await expect(signOut).toBeFocused()
        await expect(signOut).toBeInViewport({ratio:1})
        if (mobile) await page.setViewportSize({width,height:640})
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
