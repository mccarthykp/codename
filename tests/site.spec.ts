import { expect, test } from '@playwright/test'

for (const mobile of [false, true]) {
  test.describe(mobile ? 'Mobile site' : 'Desktop site', () => {
    test.use({hasTouch:mobile, viewport:mobile ? {width:390,height:844} : {width:1440,height:900}})

    test('the four links animate independently and keep their headings with reduced motion', async ({page}) => {
      await page.emulateMedia({reducedMotion:'no-preference'})
      await page.goto('./')
      const flow = page.getByRole('img', {name:'Codename connects suppliers, operations, finance, and receiving.', exact:true})
      const timings = () => flow.evaluate(node => {
        const effects = node.getAnimations({subtree:true}).map(animation => animation.effect as KeyframeEffect)
        return {
          pulses: new Set(effects.map(effect => effect.target)).size,
          durations: new Set(effects.map(effect => effect.getTiming().duration)).size,
        }
      })
      await expect.poll(timings).toEqual({pulses:4, durations:4})
      const labels = flow.locator('text')
      await expect(labels).toHaveText(['Suppliers', 'Operations', 'Finance', 'Receiving'])
      await page.emulateMedia({reducedMotion:'reduce'})
      await expect.poll(timings).toEqual({pulses:0, durations:0})
      for (const label of await labels.all()) await expect(label).toBeInViewport({ratio:1})
      if (mobile) {
        await page.setViewportSize({width:568,height:320})
        for (const label of await labels.all()) await expect(label).toBeInViewport({ratio:1})
        await page.setViewportSize({width:390,height:844})
      }
      await page.emulateMedia({reducedMotion:'no-preference'})
      await expect.poll(timings).toEqual({pulses:4, durations:4})
    })

    test('the wordmark and demo navigation preserve the page, layout and email draft', async ({page}) => {
      await page.goto('./')
      await page.evaluate(() => document.fonts.ready)
      const brand = page.getByRole('link', {name:'codename'})
      const demo = page.getByRole('link', {name:'Sign in'})
      const back = page.getByRole('link', {name:'Back'})
      const email = page.getByLabel('Email address')
      const activate = (control: typeof brand) => mobile ? control.tap() : control.click()
      await expect(page.locator('svg[class*="arrow"], svg[class*="chevron"], svg[class*="caret"]')).toHaveCount(0)
      const entryBox = await demo.boundingBox()
      const art = page.locator('.assembly img')
      const artBox = await art.boundingBox()
      const homeUrl = page.url()
      const requests: string[] = []
      page.on('request', request => {
        if (request.isNavigationRequest()) requests.push(request.url())
      })

      await email.fill('draft@example.com')
      await activate(brand)
      await expect(email).toHaveValue('draft@example.com')
      await expect(page).toHaveURL(homeUrl)
      for (const home of [brand, back]) {
        await activate(demo)
        await expect(back).toBeVisible()
        expect(await back.boundingBox()).toEqual(entryBox)
        expect(await art.boundingBox()).toEqual(artBox)
        await activate(home)
        await expect(page).toHaveURL(homeUrl)
        await expect(email).toHaveValue('draft@example.com')
        expect(await art.boundingBox()).toEqual(artBox)
      }
      await page.goBack()
      await expect(back).toBeVisible()
      await page.goForward()
      await expect(demo).toBeVisible()
      await expect(email).toHaveValue('draft@example.com')
      expect(requests).toEqual([])
    })

    test('contact dialog validates, dismisses and confirms without sending demo data', async ({page}) => {
      const posts: string[] = []
      page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()) })
      await page.goto('./')
      const talk = page.getByRole('button', {name:'Talk to us'})
      const dialog = page.getByRole('dialog', {name:'Talk to us'})
      const activate = (control: typeof talk) => mobile ? control.tap() : control.click()
      const draft = page.getByLabel('Email address')
      await draft.fill('draft@example.com')
      await activate(talk)
      await expect(dialog).toBeVisible()
      await expect(dialog.getByLabel('Name')).toBeInViewport()
      if (mobile) await activate(dialog.getByRole('button', {name:'Close'}))
      else await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(talk).toBeFocused()
      await expect(draft).toHaveValue('draft@example.com')
      await page.emulateMedia({reducedMotion:'reduce'})
      await expect.poll(() => page.locator('.assembly').evaluate(node =>
        node.getAnimations({subtree:true}).length)).toBe(0)
      await page.setViewportSize(mobile ? {width:320,height:568} : {width:1280,height:720})
      await activate(talk)
      const submit = dialog.getByRole('button', {name:'Get in touch'})
      await activate(submit)
      await expect(dialog.getByLabel('Name')).toBeFocused()
      await dialog.getByLabel('Name').fill('Sam Lee')
      await dialog.getByLabel('Work email').fill('incomplete')
      await activate(submit)
      await expect(dialog.getByLabel('Work email')).toBeFocused()
      await dialog.getByLabel('Work email').fill('visitor@example.com')
      await dialog.getByLabel('Company size').selectOption({index:2})
      await dialog.getByLabel('Job title').fill('Plant manager')
      if (!process.env.VITE_CONTACT_ENDPOINT) {
        await activate(submit)
        await expect(dialog.getByRole('status')).toContainText('weren’t sent or saved')
        expect(posts).toEqual([])
        expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toContain('visitor@example.com')
        await activate(dialog.getByRole('button', {name:'Done'}))
        await expect(dialog).toBeHidden()
        await activate(talk)
        await expect(dialog.getByLabel('Name')).toHaveValue('')
      }
      await dialog.click({position:{x:5, y:5}})
      await expect(dialog).toBeHidden()
      await expect(draft).toHaveValue('draft@example.com')
    })

    test('landing fits, validates the demo signup and opens Kevin’s dashboard', async ({page}) => {
      await page.goto('./')
      await expect(page.getByText('Pre-alpha')).toBeVisible()
      const headline = page.getByRole('heading', {name:'Manufacturing orchestration.', exact:true})
      await expect(headline).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      for (const [width,height] of mobile ? [[320,568],[375,667],[568,320],[740,360],[844,390],[390,844]] : [[1280,720],[1920,625],[768,1024],[1440,900]]) {
        await page.setViewportSize({width,height})
        expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight &&
          document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await headline.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        await expect(page.getByRole('link', {name:'Sign in', exact:true})).toBeInViewport({ratio:1})
        await expect(page.getByRole('button', {name:'Get updates'})).toBeInViewport({ratio:1})
        expect(await page.locator('.assembly img').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      }
      const email = page.getByLabel('Email address')
      const submit = page.getByRole('button', {name:'Get updates'})
      await email.fill('incomplete')
      await submit.click()
      expect(await email.evaluate(el => el.matches(':invalid'))).toBe(true)
      if (!process.env.VITE_UPDATES_ENDPOINT) {
        const posts: string[] = []
        page.on('request', req => { if (req.method() === 'POST') posts.push(req.url()) })
        const art = page.locator('.assembly img')
        const before = await art.boundingBox()
        await email.fill('visitor@example.com')
        await submit.click()
        await expect(page.getByRole('status')).toContainText('not saved')
        expect(await art.boundingBox()).toEqual(before)
        expect(posts).toEqual([])
        expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toContain('visitor@example.com')
      }
      await page.evaluate(() => sessionStorage.setItem('forgeworks.session.user.v1', 'finance'))
      await page.getByRole('link', {name:'Sign in', exact:true}).click()
      await expect(page.getByRole('heading', {name:/Sign in/})).toBeVisible()
      await page.reload()
      await page.getByRole('button', {name:'Log in'}).click()
      await expect(page).toHaveURL(/dashboard\.html/)
      if (mobile) await page.getByRole('button', {name:'Open navigation'}).tap()
      const account = page.getByRole('button', {name:'Settings, currently Kevin McCarthy'})
      await expect(account).toBeVisible()
      if (mobile) {
        await account.tap()
        await page.getByRole('menuitem', {name:'Log out'}).tap()
        await expect(headline).toBeVisible()
      }
    })
  })
}

test('existing workspace bookmarks continue to open the corresponding tab', async ({page}) => {
  await page.goto('./#orders')
  await expect(page).toHaveURL(/dashboard\.html#orders$/)
  await expect(page.getByRole('heading', {name:'Purchase orders', exact:true})).toBeVisible()
})
