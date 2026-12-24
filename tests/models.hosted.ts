import { expect, test } from '@playwright/test'
import type { ModelSettings } from '../apps/web/src/core/modelResponses'
import { openSettings } from './settings'

for (const mobile of [false,true]) {
  test.describe(mobile ? 'Mobile hosted settings' : 'Desktop hosted settings', () => {
    test.use({viewport:mobile ? {width:390,height:844} : {width:1440,height:920}, hasTouch:mobile})
    test('the hosted switch and verified actor control the entire shell', async ({page}) => {
      const access = {userId:'ops',enabled:true,codenameModel:true,workspaceModel:false,models:[],effortLevels:[]}
      await page.route('**/api/agent/models/available', route => route.fulfill({json:access}))
      await page.goto('./dashboard.html#agent')
      const model = page.locator('#main-content .composer-model')
      const denied = page.getByRole('heading',{name:'Access restricted'})
      await expect(model).toHaveText('codename model')
      if (!mobile) await page.locator('.agent-button').click()
      const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
      access.enabled = false
      await refresh()
      await expect(denied).toBeVisible()
      await expect(page.locator('a[href="#agent"],.agent-button,#agent-panel,.agent-chat')).toHaveCount(0)
      access.enabled = true
      await refresh()
      await expect(model).toHaveText('codename model')
      access.userId = 'another-member'
      await refresh()
      await expect(denied).toBeVisible()
    })

    test('keys stay out of storage, invalid responses fail closed and conflicts refresh the revision', async ({page,baseURL}) => {
      const key = 'sk-proj-synthetic_for_tests_only'
      const writes:unknown[] = []
      const external:string[] = []
      const data:ModelSettings = {
        revision:0, enabled:true, providers:{}, effortLevels:['low'], period:'2026-12',
        defaultMicroUsd:15_000_000, workspaceMicroUsd:20_000_000,
        seats:[], usage:[], canManage:true, canReadUsage:true,
      }
      let invalid = true
      await page.addInitScript(() => { sessionStorage['forgeworks.session.user.v1'] = 'admin' })
      await page.route('**/*', async route => {
        const request = route.request()
        const {origin,pathname} = new URL(request.url())
        if (origin !== new URL(baseURL!).origin) {
          external.push(origin)
          return route.abort()
        }
        if (pathname === '/api/agent/models/available') {
          const models = data.providers.openai?.models ?? []
          return route.fulfill({json:{userId:'admin',enabled:data.enabled,codenameModel:true,workspaceModel:true,
            models,effortLevels:models.length ? data.effortLevels : []}})
        }
        if (pathname !== '/api/agent/models') return route.continue()
        if (request.method() === 'POST') {
          writes.push(request.postDataJSON())
          data.revision++
          if (writes.length > 1) {
            data.workspaceMicroUsd = 45_000_000
            return route.fulfill({status:409})
          }
          data.providers.openai = {enabled:true, models:['gpt-5.4-nano'], roles:{}}
        }
        return route.fulfill({json:invalid ? {...data,canManage:'yes'} : data})
      })
      await page.goto('./dashboard.html#agent')
      if (mobile) await page.locator('.mobile-toggle').tap()
      await openSettings(page)
      const settings = page.getByRole('dialog',{name:'Settings'})
      const button = (name:string) => settings.getByRole('button',{name,exact:true})
      await button('Workspace model').click()
      await expect(settings.getByRole('alert')).toContainText('unavailable')
      invalid = false
      await button('Retry').click()
      await button('OpenAI').click()
      const field = settings.getByLabel('API key',{exact:true})
      await field.fill('sk-admin-synthetic_for_tests_only')
      await button('Save').click()
      await expect(settings.getByRole('alert')).toContainText('Admin keys are not supported')
      await expect(field).toHaveValue('')
      expect(writes).toEqual([])
      await field.fill(key)
      await button('Save').click()
      await expect(settings.getByLabel('Replace API key',{exact:true})).toHaveValue('')
      expect(writes).toEqual([{action:'key',revision:0,provider:'openai',key}])
      await button('Allowances').click()
      const cap = settings.getByLabel('Workspace cap (USD)')
      await cap.fill('50')
      await button('Save limits').click()
      await expect(settings.getByRole('alert')).toContainText('Settings changed')
      await expect(cap).toHaveValue('45.00')
      expect(writes.slice(1)).toEqual([{action:'budget',revision:1,workspaceMicroUsd:50_000_000,defaultMicroUsd:15_000_000}])
      expect(await page.evaluate(secret => JSON.stringify([localStorage,sessionStorage]).includes(secret),key)).toBe(false)
      expect(external).toEqual([])
    })
  })
}
