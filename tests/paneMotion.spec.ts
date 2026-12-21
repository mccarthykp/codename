import { expect, test, type Locator } from '@playwright/test'

// Scrub native effects rather than sampling a wall-clock delay on a busy runner.
async function seek(pane: Locator, progress: number) {
  return pane.evaluate((node, progress) => {
    const animations = node.getAnimations()
    for (const animation of animations) {
      animation.pause()
      animation.currentTime = Number(animation.effect!.getTiming().duration) * progress
    }
    const bounds = node.getBoundingClientRect()
    const editor = node.querySelector('.agent-composer')?.getBoundingClientRect()
    return {count:animations.length, top:bounds.top, x:bounds.x, width:bounds.width,
      gap:editor && bounds.bottom - editor.bottom, opacity:Number(getComputedStyle(node).opacity)}
  }, progress)
}

test.use({hasTouch:true, reducedMotion:'no-preference'})

test('Agent editor follows the bottom edge from the first frame through reversals and splits', async ({page}) => {
  await page.goto('./dashboard.html#catalog')
  await page.addStyleTag({content:'.workspace { --nav-duration-ms:10000; }'})
  const agent = page.locator('.agent-button')
  const panel = page.locator('.agent-panel')
  await agent.press('Enter')
  const first = await seek(panel, 0)
  expect(first.count).toBeGreaterThan(0)
  for (const at of [.15, .25, .4]) {
    const frame = await seek(panel, at)
    expect(frame.gap).toBeCloseTo(first.gap!, 0)
  }
  const opening = await seek(panel, .5)
  await agent.click()
  const reverse = await seek(panel, 0)
  expect(reverse.top).toBeCloseTo(opening.top, 0)
  expect((await seek(panel, .5)).gap).toBeCloseTo(first.gap!, 0)
  await agent.click()
  await page.evaluate(() => document.getAnimations().forEach(a => a.finish()))
  await expect(panel).toHaveCSS('opacity', '1')
  await page.locator('.bell-button').tap()
  expect((await seek(panel, .5)).gap).toBeCloseTo(first.gap!, 0)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect.poll(() => panel.evaluate(el => el.getAnimations().length)).toBe(0)
  await agent.press('Enter')
  await expect(panel).toBeHidden()
})

test('the mobile drawer closes toward its live edge after resizing', async ({page}) => {
  await page.setViewportSize({width:390, height:844})
  await page.goto('./dashboard.html#catalog')
  await page.addStyleTag({content:'.workspace { --nav-duration-ms:10000; }'})
  const toggle = page.locator('.mobile-toggle')
  const drawer = page.locator('.sidebar')
  await toggle.tap()
  const middle = await seek(drawer, .5)
  expect(middle.opacity).toBeCloseTo(.5)
  await toggle.tap()
  expect((await seek(drawer, 0)).x).toBeCloseTo(middle.x, 0)
  await page.setViewportSize({width:320, height:568})
  await expect.poll(async () => (await seek(drawer, .999)).width).toBeLessThan(middle.width)
  const last = await seek(drawer, .999)
  await page.evaluate(() => document.getAnimations().forEach(a => a.finish()))
  await expect(drawer).toBeHidden()
  expect((await seek(drawer, 1)).x).toBeCloseTo(last.x, 0)
})
