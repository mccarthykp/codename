import { expect, test, type Locator } from '@playwright/test'
import { checkPillPadding } from './pills'

for (const mobile of [false, true]) {
  test.describe(mobile ? 'Mobile site' : 'Desktop site', () => {
    test.use({hasTouch:mobile, viewport:mobile ? {width:390,height:844} : {width:1440,height:900}})

    async function checkAction(button: Locator) {
      await expect(button).toHaveCSS('align-items', 'center')
      await expect(button).toHaveCSS('justify-content', 'center')
      await expect(button).toHaveCSS('text-align', 'center')
    }

    test('the transparent tab logo follows the system independently of the saved theme', async ({page}) => {
      await page.addInitScript(() => localStorage.setItem('codename.theme','light'))
      const icon = page.locator('link[rel=icon]')
      for (const url of ['./','./dashboard.html#relay']) {
        await page.emulateMedia({colorScheme:'dark'})
        await page.goto(url)
        await expect(icon).toHaveAttribute('type','image/png')
        for (const colorScheme of ['dark','light','dark'] as const) {
          await page.emulateMedia({colorScheme})
          const value = colorScheme === 'dark' ? 255 : 0
          await expect.poll(() => icon.evaluate(async link => {
            const img = new Image()
            img.src = (link as HTMLLinkElement).href
            await img.decode()
            const canvas = document.createElement('canvas')
            canvas.width = canvas.height = 64
            const ctx = canvas.getContext('2d')!
            ctx.drawImage(img,0,0,64,64)
            const pixel = (x:number,y:number) => Array.from(ctx.getImageData(x,y,1,1).data)
            return [pixel(6,6),pixel(32,32),pixel(19,6)[3],pixel(58,58)[3]]
          })).toEqual([[value,value,value,255],[value,value,value,255],0,0])
        }
      }
    })

    test('the landing gradient fades smoothly toward the header actions', async ({page}) => {
      if (!mobile) await page.setViewportSize({width:3840, height:2160})
      await page.goto('./')
      const mask = await page.evaluate(() => getComputedStyle(document.documentElement, '::before').maskImage)
      expect(mask).toMatch(/linear-gradient\(to (?:top right|right top),/)
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({colorScheme})
        // Sample the clear strip above the buttons. A banded gradient paints
        // long, identical runs even where its computed CSS looks correct.
        const width = page.viewportSize()!.width
        const strip = await page.screenshot({clip:{x:0,y:0,width,height:8}})
        const {changeRate, delta} = await page.evaluate(async png => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + png
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(image, 0, 0)
          const pixels = ctx.getImageData(0, 0, image.width, image.height).data
          let changes = 0, difference = 0
          for (let y = 0; y < image.height; y++) {
            const row = y * image.width * 4
            const end = row + (image.width - 1) * 4
            difference += pixels[end] - pixels[row]
            for (let i = row + 4; i <= end; i += 4) if (pixels[i] !== pixels[i - 4]) changes++
          }
          return {changeRate:changes / (image.width * image.height), delta:difference / image.height}
        }, strip.toString('base64'))
        expect(changeRate).toBeGreaterThan(.1)
        expect(colorScheme === 'light' ? -delta : delta).toBeGreaterThan(5)
      }
    })

    test('public pages follow the device until the user chooses a theme', async ({page}) => {
      const root = page.locator('html')
      const light = 'rgb(250, 250, 250)'
      const dark = 'rgb(18, 18, 19)'
      await page.emulateMedia({colorScheme:'light'})
      await page.goto('./')
      await expect(root).toHaveCSS('background-color', light)
      const signup = page.locator('.email-bar')
      for (const button of await page.locator('.talk, .action').all()) {
        const offset = await button.evaluate(el => {
          const style = getComputedStyle(el)
          const left = el.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft)
          return el.querySelector('.button-label')!.getBoundingClientRect().left - left
        })
        expect(Math.abs(offset)).toBeLessThan(1)
        await expect(button).toHaveCSS('align-items', 'center')
        await expect(button).toHaveCSS('text-align', 'left')
      }
      for (const radius of [6, 12]) {
        if (radius === 12) await page.locator('html').evaluate(el => el.style.setProperty('--control-radius', '12px'))
        await expect(signup.locator('.action')).toHaveCSS('border-radius', radius + 'px')
        const inset = await signup.evaluate(el => {
          const style = getComputedStyle(el)
          return parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight)
        })
        await expect(signup).toHaveCSS('border-radius', (radius + inset) + 'px')
      }
      await page.getByRole('button', {name:'Talk to us'}).click()
      await expect(page.locator('.contact')).toHaveCSS('background-color', light)
      await page.emulateMedia({colorScheme:'dark'})
      await expect(page.locator('.contact')).toHaveCSS('background-color', dark)
      await page.keyboard.press('Escape')
      await page.getByRole('link', {name:'Sign in', exact:true}).click()
      await expect(page.locator('.identity')).toHaveCSS('background-color', 'rgb(22, 22, 23)')
      await page.evaluate(() => localStorage.setItem('codename.theme', 'light'))
      await page.reload()
      await expect(root).toHaveCSS('background-color', light)
      await expect(page.locator('.identity')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    })

    test('company size uses the dashboard picker and keeps the contact dialog open', async ({page}) => {
      await page.emulateMedia({colorScheme:'dark'})
      await page.goto('./')
      const activate = (control: Locator) => mobile ? control.tap() : control.click()
      await activate(page.getByRole('button', {name:'Talk to us'}))
      const dialog = page.getByRole('dialog', {name:'Talk to us'})
      const size = dialog.getByRole('combobox', {name:'Company size'})
      const close = dialog.getByRole('button', {name:'Close'})
      await expect(close).toHaveCSS('height', mobile ? '44px' : '36px')
      await expect(close).toHaveCSS('width', mobile ? '44px' : '36px')
      await expect(close.locator('svg')).toHaveCSS('width', mobile ? '16px' : '18px')
      await expect(close.locator('svg')).toHaveCSS('height', mobile ? '16px' : '18px')
      await expect(size).toHaveValue('')
      await expect(size).toHaveAttribute('required', '')
      await expect(size.locator('option:enabled')).toHaveText([
        '1–10 employees', '11–50 employees', '51–200 employees', '201–500 employees', '501–1,000 employees',
      ])
      const email = dialog.getByLabel('Work email')
      await email.focus()
      await page.keyboard.press('Tab')
      await expect(size).toBeFocused()
      await expect(size).toHaveCSS('outline-style', 'solid')
      const fieldRadius = await email.evaluate(el => getComputedStyle(el).borderRadius)
      await expect(size).toHaveCSS('border-radius', fieldRadius)
      if (!mobile) {
        await size.hover()
        await expect(size).toHaveCSS('background-color', 'rgb(56, 56, 59)')
      }
      if (!await page.evaluate(() => CSS.supports('appearance','base-select') && CSS.supports('selector(::picker(select))'))) {
        await size.selectOption('51–200')
        await expect(dialog).toBeVisible()
        expect(await dialog.locator('form').evaluate(form => new FormData(form as HTMLFormElement).get('companySize'))).toBe('51–200')
        return
      }
      await activate(size)
      const choice = size.locator('option[value="11–50"]')
      await expect(choice).toBeVisible()
      await expect(size.locator('+ svg')).toBeHidden()
      expect(await size.evaluate(el => getComputedStyle(el, '::picker(select)').borderRadius)).toBe(fieldRadius)
      const optionRadius = await size.evaluate(el => {
        const picker = getComputedStyle(el, '::picker(select)')
        return parseFloat(picker.borderRadius) - parseFloat(picker.paddingLeft) - parseFloat(picker.borderLeftWidth)
      })
      await expect(choice).toHaveCSS('border-radius', optionRadius + 'px')
      if (mobile) await expect(dialog).toHaveCSS('overflow-y', 'hidden')
      else {
        await choice.hover()
        await expect(choice).toHaveCSS('background-color', 'rgb(65, 65, 69)')
      }
      await activate(choice)
      await expect(size).toHaveValue('11–50')
      await expect(size.locator('+ svg')).toBeVisible()
      await activate(size)
      await expect(choice).toBeVisible()
      await expect(choice).toHaveCSS('height', mobile ? '44px' : '36px')
      expect(await choice.evaluate(el => getComputedStyle(el, '::after').visibility)).toBe('visible')
      expect(await size.evaluate(el => getComputedStyle(el).getPropertyValue('--selected-index'))).toBe('1')
      await page.keyboard.press('Escape')
      await expect(dialog).toBeVisible()
      await expect(size).toHaveValue('11–50')
      await size.press('Space')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(size).toHaveValue('51–200')
      expect(await dialog.locator('form').evaluate(form => new FormData(form as HTMLFormElement).get('companySize'))).toBe('51–200')
    })

    test('the wordmark and demo navigation preserve the page, layout and email draft', async ({page}) => {
      await page.goto('./')
      await page.evaluate(() => document.fonts.ready)
      const brand = page.getByRole('link', {name:'codename'})
      await expect(brand).toHaveCSS('column-gap', '8px')
      const demo = page.getByRole('link', {name:'Sign in'})
      const back = page.getByRole('link', {name:'Back'})
      const email = page.getByLabel('Email address')
      const activate = (control: typeof brand) => mobile ? control.tap() : control.click()
      await expect(page.locator('svg[class*="arrow"], svg[class*="chevron"], svg[class*="caret"]')).toHaveCount(0)
      const entryBox = await demo.boundingBox()
      const header = page.locator('header')
      const headerBox = await header.boundingBox()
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
        expect(await header.boundingBox()).toEqual(headerBox)
        await activate(home)
        await expect(page).toHaveURL(homeUrl)
        await expect(email).toHaveValue('draft@example.com')
        expect(await header.boundingBox()).toEqual(headerBox)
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
      await checkPillPadding(page.locator('.entry:visible, .talk'))
      await activate(talk)
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('heading')).toBeFocused()
      await expect(dialog.getByRole('heading')).toHaveCSS('outline-style','none')
      await expect(dialog.getByRole('button',{name:'Close'})).not.toBeFocused()
      await page.keyboard.press('Tab')
      await expect(dialog.getByLabel('Name')).toBeFocused()
      await expect(dialog.getByLabel('Name')).toHaveCSS('outline-width','2px')
      await expect(dialog.getByLabel('Name')).toBeInViewport()
      if (mobile) await activate(dialog.getByRole('button', {name:'Close'}))
      else await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(talk).toBeFocused()
      await expect(talk).toHaveCSS('outline-style',mobile ? 'none' : 'solid')
      await expect(draft).toHaveValue('draft@example.com')
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.setViewportSize(mobile ? {width:320,height:568} : {width:1280,height:720})
      await activate(talk)
      const submit = dialog.getByRole('button', {name:'Get in touch'})
      await checkPillPadding(page.locator('.contact .action'))
      await checkAction(submit)
      await activate(submit)
      await expect(dialog.getByLabel('Name')).toBeFocused()
      await dialog.getByLabel('Name').fill('Sam Lee')
      await dialog.getByLabel('Work email').fill('incomplete')
      await activate(submit)
      await expect(dialog.getByLabel('Work email')).toBeFocused()
      await dialog.getByLabel('Work email').fill('visitor@example.com')
      await activate(submit)
      await expect(dialog.getByLabel('Company size')).toBeFocused()
      await dialog.getByLabel('Company size').selectOption('11–50')
      await dialog.getByLabel('Job title').fill('Plant manager')
      if (!process.env.VITE_CONTACT_ENDPOINT) {
        await activate(submit)
        await expect(dialog.getByRole('status')).toContainText('weren’t sent or saved')
        expect(posts).toEqual([])
        expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toContain('visitor@example.com')
        await checkAction(dialog.getByRole('button', {name:'Done'}))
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
      for (const [width,height] of mobile ? [[320,568],[375,667],[568,320],[740,360],[844,390],[390,844]] : [[1280,720],[1920,625],[3840,2160],[768,1024],[1440,900]]) {
        await page.setViewportSize({width,height})
        expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight &&
          document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await headline.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        await expect(page.getByRole('link', {name:'Sign in', exact:true})).toBeInViewport({ratio:1})
        await expect(page.getByRole('button', {name:'Get updates'})).toBeInViewport({ratio:1})
      }
      const email = page.getByLabel('Email address')
      const submit = page.getByRole('button', {name:'Get updates'})
      await email.fill('incomplete')
      await submit.click()
      expect(await email.evaluate(el => el.matches(':invalid'))).toBe(true)
      if (!process.env.VITE_UPDATES_ENDPOINT) {
        const posts: string[] = []
        page.on('request', req => { if (req.method() === 'POST') posts.push(req.url()) })
        const before = await headline.boundingBox()
        await email.fill('visitor@example.com')
        await submit.click()
        await expect(page.getByRole('status')).toContainText('not saved')
        expect(await headline.boundingBox()).toEqual(before)
        expect(posts).toEqual([])
        expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toContain('visitor@example.com')
      }
      await page.evaluate(() => sessionStorage.setItem('forgeworks.session.user.v1', 'finance'))
      await page.getByRole('link', {name:'Sign in', exact:true}).click()
      await expect(page.getByRole('heading', {name:/Sign in/})).toBeVisible()
      await page.reload()
      await checkAction(page.getByRole('button', {name:'Log in'}))
      await page.getByRole('button', {name:'Log in'}).click()
      await expect(page).toHaveURL(/dashboard\.html/)
      if (mobile) await page.getByRole('button', {name:'Open navigation'}).tap()
      const account = page.getByRole('button', {name:'Settings, currently Kevin McCarthy'})
      await expect(account).toBeVisible()
      if (mobile) {
        await account.tap()
        await page.getByRole('menuitem', {name:'Sign out'}).tap()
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
